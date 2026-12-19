import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';

import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

const COMIN = '@COMIN@';
const JOURNALCTL = '@JOURNALCTL@';
const POLL_SECONDS = 2;
const UUID = 'comin-status@enei.si';

Gio._promisify(Gio.Subprocess.prototype, 'communicate_utf8_async');
Gio._promisify(Gio.Subprocess.prototype, 'wait_check_async');

function truncate(text, maxLength = 64) {
    const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
    if (clean.length <= maxLength)
        return clean;
    return `${clean.slice(0, maxLength - 1)}…`;
}

function relativeTime(iso) {
    if (!iso)
        return '';

    const date = new Date(iso);
    if (Number.isNaN(date.getTime()))
        return '';

    const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
    if (seconds < 60)
        return 'just now';

    const minutes = Math.floor(seconds / 60);
    if (minutes < 60)
        return `${minutes}m ago`;

    const hours = Math.floor(minutes / 60);
    if (hours < 24)
        return `${hours}h ago`;

    const days = Math.floor(hours / 24);
    return `${days}d ago`;
}

function generationFromState(builder, deployer) {
    const builderGeneration = builder?.generation ?? null;
    const deployment = deployer?.deployment ?? null;

    // Evaluation/build states and failures belong to the builder's current
    // generation; only fall back to the deployed generation when idle.
    if (
        builder?.is_evaluating ||
        builder?.is_building ||
        builderGeneration?.eval_status === 'failed' ||
        builderGeneration?.build_status === 'failed'
    )
        return builderGeneration;

    return deployment?.generation ?? builderGeneration;
}

function gitFromGeneration(generation) {
    return generation?.source?.git ?? null;
}

const CominIndicator = GObject.registerClass(
class CominIndicator extends PanelMenu.Button {
    _init() {
        super._init(0.0, 'Comin Status');

        this._destroyed = false;
        this._polling = false;
        this._fetchingCause = false;
        this._togglingPause = false;
        this._suspended = false;
        this._lastPhase = 'offline';
        this._timeoutId = 0;
        this._cancellable = new Gio.Cancellable();

        this._box = new St.BoxLayout({
            style_class: 'panel-status-menu-box comin-status-box',
        });

        this._icon = new St.Icon({
            icon_name: 'view-refresh-symbolic',
            style_class: 'system-status-icon comin-status-icon',
        });
        this._label = new St.Label({
            text: '',
            style_class: 'comin-status-label',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._label.visible = false;

        this._box.add_child(this._icon);
        this._box.add_child(this._label);
        this.add_child(this._box);

        this._statusItem = this._addInfoItem('Comin · Checking…', 'comin-status-title');
        this._detailItem = this._addInfoItem('', 'comin-commit');
        this._subjectItem = this._addInfoItem('', 'comin-subject');
        this._deployItem = this._addInfoItem('', 'comin-muted');
        this._errorItem = this._addInfoItem('', 'comin-error');

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        this._pauseItem = new PopupMenu.PopupImageMenuItem(
            'Pause builds',
            'media-playback-pause-symbolic'
        );
        this._pauseItem.connect('activate', () => this._togglePause());
        this.menu.addMenuItem(this._pauseItem);

        this._fetchItem = new PopupMenu.PopupImageMenuItem(
            'Fetch now',
            'view-refresh-symbolic'
        );
        this._fetchItem.connect('activate', () => this._fetchNow());
        this.menu.addMenuItem(this._fetchItem);

        this.connect('destroy', () => this._cleanup());

        this._applyUnavailable('Waiting for comin…');
        this._timeoutId = GLib.timeout_add_seconds(
            GLib.PRIORITY_DEFAULT,
            POLL_SECONDS,
            () => {
                this._poll();
                return GLib.SOURCE_CONTINUE;
            }
        );
        this._poll();
    }

    _addInfoItem(text, styleClass = '') {
        const item = new PopupMenu.PopupMenuItem(text);
        item.reactive = false;
        item.can_focus = false;
        item.add_style_class_name('comin-info-item');
        item.label.add_style_class_name('comin-info-label');
        if (styleClass)
            item.label.add_style_class_name(styleClass);
        item.label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this.menu.addMenuItem(item);
        return item;
    }

    _setInfoItem(item, text) {
        const value = String(text ?? '');
        item.label.text = value;
        item.visible = value.length > 0;
    }

    _setVisualState(phase) {
        for (const cls of [
            'comin-status-updating',
            'comin-status-failed',
            'comin-status-suspended',
            'comin-status-offline',
        ])
            this._box.remove_style_class_name(cls);

        const visuals = {
            evaluating: { icon: 'view-refresh-symbolic', label: 'Evaluating…', cls: 'comin-status-updating' },
            building: { icon: 'view-refresh-symbolic', label: 'Building…', cls: 'comin-status-updating' },
            deploying: { icon: 'view-refresh-symbolic', label: 'Deploying…', cls: 'comin-status-updating' },
            'eval-failed': { icon: 'dialog-warning-symbolic', label: 'Eval failed', cls: 'comin-status-failed' },
            'build-failed': { icon: 'dialog-warning-symbolic', label: 'Build failed', cls: 'comin-status-failed' },
            'deploy-failed': { icon: 'dialog-warning-symbolic', label: 'Deploy failed', cls: 'comin-status-failed' },
            suspended: { icon: 'media-playback-pause-symbolic', label: 'Paused', cls: 'comin-status-suspended' },
            reboot: { icon: 'system-reboot-symbolic', label: 'Reboot', cls: '' },
            offline: { icon: 'network-offline-symbolic', label: 'Offline', cls: 'comin-status-offline' },
            idle: { icon: 'object-select-symbolic', label: '', cls: '' },
        };

        const visual = visuals[phase] ?? visuals.offline;
        this._icon.icon_name = visual.icon;
        this._label.text = visual.label;
        this._label.visible = visual.label.length > 0;
        if (visual.cls)
            this._box.add_style_class_name(visual.cls);
    }

    _setActionEnabled(item, enabled) {
        item.setSensitive(enabled);
        item.reactive = enabled;
    }

    _syncPauseAction() {
        const label = this._suspended ? 'Resume builds' : 'Pause builds';
        const icon = this._suspended
            ? 'media-playback-start-symbolic'
            : 'media-playback-pause-symbolic';
        this._pauseItem.label.text = label;
        this._pauseItem.setIcon(icon);
    }

    _applyUnavailable(reason) {
        this._lastPhase = 'offline';
        this._suspended = false;
        this._setVisualState('offline');
        this._setInfoItem(this._statusItem, 'Comin · Unavailable');
        this._setInfoItem(this._detailItem, '');
        this._setInfoItem(this._subjectItem, '');
        this._setInfoItem(this._deployItem, '');
        this._setInfoItem(this._errorItem, `Error: ${truncate(reason, 120)}`);
        this._syncPauseAction();
        this._setActionEnabled(this._pauseItem, false);
        this._setActionEnabled(this._fetchItem, false);
    }

    _applyState(state) {
        const builder = state.builder ?? {};
        const deployer = state.deployer ?? {};
        const builderGeneration = builder.generation ?? null;
        const deployment = deployer.deployment ?? null;
        const generation = generationFromState(builder, deployer);
        const git = gitFromGeneration(generation);

        this._suspended = Boolean(state.is_suspended);

        let phase = 'idle';
        if (builder.is_evaluating)
            phase = 'evaluating';
        else if (builder.is_building)
            phase = 'building';
        else if (deployer.is_deploying)
            phase = 'deploying';
        else if (this._suspended)
            phase = 'suspended';
        else if (builderGeneration?.eval_status === 'failed')
            phase = 'eval-failed';
        else if (builderGeneration?.build_status === 'failed')
            phase = 'build-failed';
        else if (deployment?.status === 'failed')
            phase = 'deploy-failed';
        else if (state.need_to_reboot)
            phase = 'reboot';

        this._lastPhase = phase;
        this._setVisualState(phase);

        const branch = git?.selected_branch_name || 'main';
        const statusLabels = {
            evaluating: `Comin · Evaluating ${branch}`,
            building: `Comin · Building ${branch}`,
            deploying: `Comin · Deploying ${branch}`,
            'eval-failed': `Comin · Evaluation failed`,
            'build-failed': `Comin · Build failed`,
            'deploy-failed': `Comin · Deployment failed`,
            suspended: `Comin · Paused`,
            reboot: `Comin · Reboot required`,
            idle: `Comin · Up to date`,
        };
        this._setInfoItem(this._statusItem, statusLabels[phase]);

        if (git) {
            const commit = truncate(git.selected_commit_id ?? '', 7);
            const subject = truncate(git.selected_commit_msg ?? '', 64);
            this._setInfoItem(this._detailItem, `${branch} @ ${commit}`);
            this._setInfoItem(this._subjectItem, subject);
        } else {
            this._setInfoItem(this._detailItem, '');
            this._setInfoItem(this._subjectItem, '');
        }

        if (deployment) {
            const operation = deployment.operation || deployment.operation_submitted || 'switch';
            const when = relativeTime(deployment.ended_at || deployment.started_at);
            this._setInfoItem(
                this._deployItem,
                `Last deploy: ${deployment.status ?? 'unknown'} · ${operation}${when ? ` · ${when}` : ''}`
            );
        } else {
            this._setInfoItem(this._deployItem, '');
        }

        const error =
            builderGeneration?.eval_err ||
            builderGeneration?.build_err ||
            deployment?.error_msg ||
            '';
        this._setInfoItem(
            this._errorItem,
            error ? `Error: ${truncate(error, 120)}` : ''
        );

        this._syncPauseAction();
        this._setActionEnabled(this._pauseItem, true);
        this._setActionEnabled(this._fetchItem, true);
    }

    async _refreshFailureCause() {
        if (this._fetchingCause || this._destroyed)
            return;

        this._fetchingCause = true;
        try {
            const proc = Gio.Subprocess.new(
                [JOURNALCTL, '-u', 'comin', '-n', '80', '--no-pager', '-o', 'cat'],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE
            );
            const [stdout] = await proc.communicate_utf8_async(null, this._cancellable);
            if (this._destroyed || !this._lastPhase.endsWith('-failed'))
                return;

            const lines = (stdout ?? '')
                .split('\n')
                .map(line => line
                    .replace(/^\s*logs:\s*/, '')
                    .replace(/^[^:]+>\s*/, '')
                    .trim())
                .filter(Boolean);

            let best = '';
            let bestRank = 0;
            for (const line of lines) {
                let rank = 0;
                if (/No space left on device/i.test(line))
                    rank = 4;
                else if (/error:/i.test(line))
                    rank = 3;
                else if (/failed|failure/i.test(line))
                    rank = 2;

                if (rank >= bestRank && rank > 0) {
                    best = line;
                    bestRank = rank;
                }
            }

            if (best)
                this._setInfoItem(this._errorItem, `Error: ${truncate(best, 110)}`);
        } catch {
            // Journal access can fail; keep the generic error from the state.
        } finally {
            this._fetchingCause = false;
        }
    }

    async _poll() {
        if (this._destroyed || this._polling)
            return;

        this._polling = true;
        try {
            const proc = Gio.Subprocess.new(
                [COMIN, 'status', '--json'],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE
            );
            const [stdout] = await proc.communicate_utf8_async(null, this._cancellable);
            if (this._destroyed)
                return;
            if (!stdout)
                throw new Error('comin status returned no output');

            this._applyState(JSON.parse(stdout));
            if (this._lastPhase.endsWith('-failed'))
                this._refreshFailureCause();
        } catch (error) {
            if (!this._destroyed)
                this._applyUnavailable(error?.message ?? String(error));
        } finally {
            this._polling = false;
        }
    }

    async _runCominCommand(command) {
        if (this._destroyed)
            return;
        try {
            const proc = Gio.Subprocess.new(
                [COMIN, command],
                Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE
            );
            await proc.wait_check_async(null);
        } catch {
            // The status poll will show the actual service state.
        }
        if (!this._destroyed)
            this._poll();
    }

    async _fetchNow() {
        await this._runCominCommand('fetch');
    }

    async _togglePause() {
        if (this._togglingPause || this._destroyed)
            return;
        this._togglingPause = true;
        this._setActionEnabled(this._pauseItem, false);
        this._setActionEnabled(this._fetchItem, false);
        try {
            await this._runCominCommand(this._suspended ? 'resume' : 'suspend');
        } finally {
            this._togglingPause = false;
        }
    }

    _cleanup() {
        if (this._destroyed)
            return;
        this._destroyed = true;
        if (this._timeoutId) {
            GLib.source_remove(this._timeoutId);
            this._timeoutId = 0;
        }
        this._cancellable?.cancel();
        this._cancellable = null;
    }
});

export default class CominStatusExtension extends Extension {
    enable() {
        this._indicator = new CominIndicator();
        Main.panel.addToStatusArea(UUID, this._indicator);
    }

    disable() {
        this._indicator?.destroy();
        this._indicator = null;
    }
}
