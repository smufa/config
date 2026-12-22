import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import Soup from 'gi://Soup?version=3.0';
import St from 'gi://St';

import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

const COMIN = '@COMIN@';
const JOURNALCTL = '@JOURNALCTL@';
const SYSTEMCTL = '@SYSTEMCTL@';
const POLL_SECONDS = 2;
const REMOTE_POLL_SECONDS = 10;
const DETAILS_POLL_SECONDS = 15;
const STATUS_PORT = 8092;
const MONITORED_HOSTS = ['kista', 'tablet', 'vps'];
const FALLBACK_REMOTE_URL = 'https://git.enei.si/enei/config';
const FORGEJO_ICON = 'web-browser-symbolic';
const JOURNAL_LINES = 6;

Gio._promisify(Gio.Subprocess.prototype, 'communicate_utf8_async');
Gio._promisify(Gio.Subprocess.prototype, 'wait_check_async');
Gio._promisify(Soup.Session.prototype, 'send_and_read_async', 'send_and_read_finish');

const PHASE_VISUALS = {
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

const PHASE_SHORT_LABELS = {
    evaluating: 'Evaluating…',
    building: 'Building…',
    deploying: 'Deploying…',
    'eval-failed': 'Eval failed',
    'build-failed': 'Build failed',
    'deploy-failed': 'Deploy failed',
    suspended: 'Paused',
    reboot: 'Reboot required',
    offline: 'Offline',
    idle: 'Up to date',
};

const PHASE_STATUS_LABELS = {
    evaluating: 'Comin · Evaluating',
    building: 'Comin · Building',
    deploying: 'Comin · Deploying',
    'eval-failed': 'Comin · Evaluation failed',
    'build-failed': 'Comin · Build failed',
    'deploy-failed': 'Comin · Deployment failed',
    suspended: 'Comin · Paused',
    reboot: 'Comin · Reboot required',
    idle: 'Comin · Up to date',
    offline: 'Comin · Unavailable',
};

const HOST_PHASE_CLASSES = {
    evaluating: 'comin-phase-updating',
    building: 'comin-phase-updating',
    deploying: 'comin-phase-updating',
    'eval-failed': 'comin-phase-failed',
    'build-failed': 'comin-phase-failed',
    'deploy-failed': 'comin-phase-failed',
    suspended: 'comin-phase-suspended',
    reboot: 'comin-phase-reboot',
    offline: 'comin-phase-offline',
    idle: 'comin-phase-ok',
};

const ALL_HOST_PHASE_CLASSES = [...new Set(Object.values(HOST_PHASE_CLASSES))];

function truncate(text, maxLength = 64) {
    const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
    if (clean.length <= maxLength)
        return clean;
    return `${clean.slice(0, maxLength - 1)}…`;
}

function relativeTime(iso) {
    if (!iso || String(iso).startsWith('0001-'))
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

function formatUptime(seconds) {
    if (!Number.isFinite(seconds))
        return '';

    let remaining = Math.max(0, Math.floor(seconds));
    const days = Math.floor(remaining / 86400);
    remaining %= 86400;
    const hours = Math.floor(remaining / 3600);
    remaining %= 3600;
    const minutes = Math.floor(remaining / 60);

    if (days > 0)
        return `${days}d ${hours}h`;
    if (hours > 0)
        return `${hours}h ${minutes}m`;
    return `${minutes}m`;
}

function formatGiB(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0)
        return '';
    return (bytes / 1073741824).toFixed(1);
}

function formatSystemLine(system, needReboot) {
    if (!system)
        return '';

    const parts = [];
    if (Number.isFinite(system.uptime_seconds))
        parts.push(`Up ${formatUptime(system.uptime_seconds)}`);

    const load = Array.isArray(system.load) ? system.load : [];
    if (load.length > 0 && Number.isFinite(Number(load[0])))
        parts.push(`load ${Number(load[0]).toFixed(2)}`);

    const memory = system.memory ?? {};
    const total = Number(memory.total) || 0;
    const available = Number(memory.available) || 0;
    if (total > 0) {
        const used = Math.max(0, total - available);
        parts.push(`mem ${formatGiB(used)}/${formatGiB(total)} GiB`);
    }

    if (needReboot)
        parts.push('reboot required');

    return parts.join(' · ');
}

function formatFailedUnits(units) {
    if (!Array.isArray(units) || units.length === 0)
        return '';

    const names = units
        .map(unit => (typeof unit === 'string' ? unit : unit?.unit))
        .filter(Boolean);
    if (names.length === 0)
        return '';

    return `Failed units: ${truncate(names.join(', '), 92)}`;
}

function decodeText(data) {
    if (typeof data === 'string')
        return data;
    return new TextDecoder('utf-8').decode(data);
}

function readTextFile(path) {
    try {
        const [ok, contents] = GLib.file_get_contents(path);
        if (!ok)
            return '';
        return decodeText(contents);
    } catch {
        return '';
    }
}

function readLocalSystem() {
    const uptime = parseFloat(readTextFile('/proc/uptime').split(/\s+/)[0]);
    const load = readTextFile('/proc/loadavg')
        .split(/\s+/)
        .slice(0, 3)
        .map(Number)
        .filter(Number.isFinite);

    const memory = { total: 0, available: 0 };
    for (const line of readTextFile('/proc/meminfo').split('\n')) {
        const match = /^(\w+):\s+(\d+)/.exec(line);
        if (!match)
            continue;
        if (match[1] === 'MemTotal')
            memory.total = Number(match[2]) * 1024;
        else if (match[1] === 'MemAvailable')
            memory.available = Number(match[2]) * 1024;
    }

    return {
        uptime_seconds: Number.isFinite(uptime) ? uptime : null,
        load,
        memory,
    };
}

function parseFailedUnits(output) {
    const units = [];
    for (const rawLine of String(output ?? '').split('\n')) {
        const line = rawLine.trim();
        if (!line)
            continue;

        const match = /^(\S+)\s+\S+\s+\S+\s+\S+\s*(.*)$/.exec(line);
        if (match)
            units.push({ unit: match[1].replace(/^●\s*/, ''), description: match[2] ?? '' });
    }
    return units;
}

function extractJournalCause(lines) {
    let best = '';
    let bestRank = 0;
    for (const rawLine of lines ?? []) {
        const line = String(rawLine)
            .replace(/^\s*logs:\s*/, '')
            .replace(/^[^:]+>\s*/, '')
            .trim();
        if (!line)
            continue;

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
    return best;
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

function forgejoCommitUrl(git) {
    const commit = git?.selected_commit_id;
    if (!commit)
        return '';

    let base = String(git?.selected_remote_url || FALLBACK_REMOTE_URL).trim();
    base = base.replace(/\.git$/, '');
    return `${base}/commit/${encodeURIComponent(commit)}`;
}

function deriveStatus(state) {
    const builder = state?.builder ?? {};
    const deployer = state?.deployer ?? {};
    const builderGeneration = builder.generation ?? null;
    const deployment = deployer.deployment ?? null;
    const generation = generationFromState(builder, deployer);
    const git = gitFromGeneration(generation);
    const suspended = Boolean(state?.is_suspended);

    let phase = 'idle';
    if (builder.is_evaluating)
        phase = 'evaluating';
    else if (builder.is_building)
        phase = 'building';
    else if (deployer.is_deploying)
        phase = 'deploying';
    else if (suspended)
        phase = 'suspended';
    else if (builderGeneration?.eval_status === 'failed')
        phase = 'eval-failed';
    else if (builderGeneration?.build_status === 'failed')
        phase = 'build-failed';
    else if (deployment?.status === 'failed')
        phase = 'deploy-failed';
    else if (state?.need_to_reboot)
        phase = 'reboot';

    const branch = git?.selected_branch_name || 'main';
    const commit = git?.selected_commit_id ?? '';
    const subject = String(git?.selected_commit_msg ?? '').trim();
    const commitUrl = forgejoCommitUrl(git);

    let deploymentText = '';
    if (deployment) {
        const operation = deployment.operation || deployment.operation_submitted || 'switch';
        const when = relativeTime(deployment.ended_at || deployment.started_at);
        deploymentText = `Last deploy: ${deployment.status ?? 'unknown'} · ${operation}${when ? ` · ${when}` : ''}`;
    }

    const error =
        builderGeneration?.eval_err ||
        builderGeneration?.build_err ||
        deployment?.error_msg ||
        '';

    return {
        phase,
        suspended,
        needReboot: Boolean(state?.need_to_reboot),
        branch,
        commit,
        subject,
        commitUrl,
        deploymentText,
        error,
    };
}

function addInfoItem(menu, text, styleClass = '') {
    const item = new PopupMenu.PopupMenuItem(text);
    item.reactive = false;
    item.can_focus = false;
    item.add_style_class_name('comin-info-item');
    item.label.add_style_class_name('comin-info-label');
    if (styleClass)
        item.label.add_style_class_name(styleClass);
    item.label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    menu.addMenuItem(item);
    return item;
}

function setInfoItem(item, text) {
    const value = String(text ?? '');
    item.label.text = value;
    item.visible = value.length > 0;
}

function createDetailsView(menu) {
    return {
        systemItem: addInfoItem(menu, '', 'comin-muted'),
        failedItem: addInfoItem(menu, '', 'comin-error'),
        journalItems: Array.from({ length: JOURNAL_LINES }, () =>
            addInfoItem(menu, '', 'comin-log')
        ),
    };
}

function applyDetailsView(view, system, failedUnits, journalTail, needReboot) {
    setInfoItem(view.systemItem, formatSystemLine(system, needReboot));
    setInfoItem(view.failedItem, formatFailedUnits(failedUnits));

    const lines = (journalTail ?? [])
        .map(line => String(line).trim())
        .filter(Boolean)
        .slice(-JOURNAL_LINES);

    for (let i = 0; i < view.journalItems.length; i++) {
        const line = lines[i];
        setInfoItem(view.journalItems[i], line ? truncate(line, 110) : '');
    }
}

function clearDetailsView(view) {
    applyDetailsView(view, null, [], [], false);
}

function findTailscaleBinary() {
    const found = GLib.find_program_in_path('tailscale');
    if (found)
        return found;
    const fallback = '/run/current-system/sw/bin/tailscale';
    if (GLib.file_test(fallback, GLib.FileTest.IS_EXECUTABLE))
        return fallback;
    return null;
}

const CominIndicator = GObject.registerClass(
class CominIndicator extends PanelMenu.Button {
    _init() {
        super._init(0.0, 'Comin Status');

        this._destroyed = false;
        this._polling = false;
        this._pollingRemote = false;
        this._pollingDetails = false;
        this._tailnetPolling = false;
        this._togglingPause = false;
        this._suspended = false;
        this._lastPhase = 'offline';
        this._timeoutId = 0;
        this._remoteTimeoutId = 0;
        this._detailsTimeoutId = 0;
        this._cancellable = new Gio.Cancellable();
        this._session = new Soup.Session();
        try {
            this._session.timeout = 3;
        } catch {
            // Older libsoup may not expose the property; rely on cancellable.
        }
        this._tailnetPeers = new Map();
        this._tailnetError = null;
        this._localDetails = null;
        this._localErrorCause = '';
        this._localCommitUrl = '';
        this._localNeedReboot = false;
        this._hosts = new Map();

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

        this._openItem = new PopupMenu.PopupImageMenuItem(
            'Open commit in Forgejo',
            FORGEJO_ICON
        );
        this._openItem.connect('activate', () => this._openUrl(this._localCommitUrl));
        this._openItem.visible = false;
        this.menu.addMenuItem(this._openItem);

        this._detailsItem = new PopupMenu.PopupSubMenuMenuItem('Details');
        this.menu.addMenuItem(this._detailsItem);
        this._localDetailsView = createDetailsView(this._detailsItem.menu);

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

        const localHostname = GLib.get_host_name().toLowerCase();
        const remoteHosts = MONITORED_HOSTS.filter(host => host !== localHostname);
        if (remoteHosts.length > 0) {
            this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
            const heading = new PopupMenu.PopupMenuItem('Devices');
            heading.reactive = false;
            heading.can_focus = false;
            heading.add_style_class_name('comin-info-item');
            heading.label.add_style_class_name('comin-info-label');
            heading.label.add_style_class_name('comin-section-title');
            this.menu.addMenuItem(heading);

            for (const hostName of remoteHosts)
                this._hosts.set(hostName, this._createHostView(hostName));
        }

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
        this._remoteTimeoutId = GLib.timeout_add_seconds(
            GLib.PRIORITY_DEFAULT,
            REMOTE_POLL_SECONDS,
            () => {
                this._pollRemote();
                return GLib.SOURCE_CONTINUE;
            }
        );
        this._detailsTimeoutId = GLib.timeout_add_seconds(
            GLib.PRIORITY_DEFAULT,
            DETAILS_POLL_SECONDS,
            () => {
                this._pollLocalDetails();
                return GLib.SOURCE_CONTINUE;
            }
        );

        this._poll();
        this._pollRemote();
        this._pollLocalDetails();
    }

    _addInfoItem(text, styleClass = '') {
        return addInfoItem(this.menu, text, styleClass);
    }

    _setInfoItem(item, text) {
        setInfoItem(item, text);
    }

    _createHostView(hostName) {
        const item = new PopupMenu.PopupSubMenuMenuItem(`${hostName} · Checking…`);
        this.menu.addMenuItem(item);

        const view = {
            name: hostName,
            item,
            network: null,
            tailnetError: null,
            reachable: false,
            error: null,
            data: null,
            info: null,
            commitUrl: '',
            onlineItem: addInfoItem(item.menu, '', 'comin-muted'),
            statusItem: addInfoItem(item.menu, 'Comin · Checking…', 'comin-status-title'),
            detailItem: addInfoItem(item.menu, '', 'comin-commit'),
            subjectItem: addInfoItem(item.menu, '', 'comin-subject'),
            deployItem: addInfoItem(item.menu, '', 'comin-muted'),
            errorItem: addInfoItem(item.menu, '', 'comin-error'),
            details: createDetailsView(item.menu),
            openItem: new PopupMenu.PopupImageMenuItem(
                'Open commit in Forgejo',
                FORGEJO_ICON
            ),
        };

        view.openItem.connect('activate', () => this._openUrl(view.commitUrl));
        view.openItem.visible = false;
        item.menu.addMenuItem(view.openItem);
        return view;
    }

    _setHostPhase(view, phase) {
        for (const cls of ALL_HOST_PHASE_CLASSES)
            view.item.label.remove_style_class_name(cls);
        const cls = HOST_PHASE_CLASSES[phase];
        if (cls)
            view.item.label.add_style_class_name(cls);
    }

    _setVisualState(phase) {
        for (const cls of [
            'comin-status-updating',
            'comin-status-failed',
            'comin-status-suspended',
            'comin-status-offline',
        ])
            this._box.remove_style_class_name(cls);

        const visual = PHASE_VISUALS[phase] ?? PHASE_VISUALS.offline;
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
        this._localNeedReboot = false;
        this._localCommitUrl = '';
        this._setVisualState('offline');
        this._setInfoItem(this._statusItem, 'Comin · Unavailable');
        this._setInfoItem(this._detailItem, '');
        this._setInfoItem(this._subjectItem, '');
        this._setInfoItem(this._deployItem, '');
        this._setInfoItem(this._errorItem, `Error: ${truncate(reason, 120)}`);
        this._openItem.visible = false;
        this._syncPauseAction();
        this._setActionEnabled(this._pauseItem, false);
        this._setActionEnabled(this._fetchItem, false);
    }

    _applyState(state) {
        const info = deriveStatus(state);
        this._suspended = info.suspended;
        this._lastPhase = info.phase;
        this._localNeedReboot = info.needReboot;
        this._localCommitUrl = info.commitUrl;

        this._setVisualState(info.phase);
        this._setInfoItem(
            this._statusItem,
            `${PHASE_STATUS_LABELS[info.phase] ?? PHASE_STATUS_LABELS.offline}${
                ['evaluating', 'building', 'deploying'].includes(info.phase)
                    ? ` ${info.branch}`
                    : ''
            }`
        );

        if (info.commit) {
            this._setInfoItem(
                this._detailItem,
                `${info.branch} @ ${truncate(info.commit, 7)}`
            );
            this._setInfoItem(this._subjectItem, truncate(info.subject, 64));
        } else {
            this._setInfoItem(this._detailItem, '');
            this._setInfoItem(this._subjectItem, '');
        }

        this._setInfoItem(this._deployItem, info.deploymentText);

        const error = this._lastPhase.endsWith('-failed')
            ? this._localErrorCause || info.error
            : info.error;
        this._setInfoItem(
            this._errorItem,
            error ? `Error: ${truncate(error, 120)}` : ''
        );
        if (!this._lastPhase.endsWith('-failed'))
            this._localErrorCause = '';

        this._openItem.visible = Boolean(info.commitUrl);
        this._setActionEnabled(this._openItem, Boolean(info.commitUrl));

        if (this._localDetails) {
            this._setInfoItem(
                this._localDetailsView.systemItem,
                formatSystemLine(this._localDetails.system, info.needReboot)
            );
        }

        this._syncPauseAction();
        this._setActionEnabled(this._pauseItem, true);
        this._setActionEnabled(this._fetchItem, true);
    }

    _applyLocalDetails(details) {
        this._localDetails = details;
        applyDetailsView(
            this._localDetailsView,
            details.system,
            details.failed_units,
            details.journal_tail,
            this._localNeedReboot
        );

        if (this._lastPhase.endsWith('-failed')) {
            const cause = extractJournalCause(details.journal_tail);
            if (cause) {
                this._localErrorCause = cause;
                this._setInfoItem(this._errorItem, `Error: ${truncate(cause, 110)}`);
            }
        } else {
            this._localErrorCause = '';
        }
    }

    _setHostLabel(view, phase, text) {
        view.item.label.text = text;
        this._setHostPhase(view, phase);
    }

    _applyHostView(view) {
        let displayPhase = 'offline';
        let shortLabel = 'Unavailable';

        const tailnetKnown = !view.tailnetError;
        if (!tailnetKnown) {
            displayPhase = 'offline';
            shortLabel = 'Unavailable';
        } else if (!view.network) {
            displayPhase = 'offline';
            shortLabel = 'Not on tailnet';
        } else if (!view.network.online) {
            displayPhase = 'offline';
            shortLabel = 'Offline';
        } else if (!view.reachable) {
            displayPhase = 'offline';
            shortLabel = 'Unreachable';
        } else if (view.info) {
            displayPhase = view.info.phase;
            shortLabel = PHASE_SHORT_LABELS[displayPhase] ?? 'Unknown';
        } else if (view.data?.comin_error) {
            displayPhase = 'offline';
            shortLabel = 'Comin unavailable';
        } else {
            displayPhase = 'offline';
            shortLabel = 'Unreachable';
        }

        this._setHostLabel(view, displayPhase, `${view.name} · ${shortLabel}`);

        let onlineText = '';
        if (view.tailnetError)
            onlineText = `Tailnet · Unavailable (${truncate(view.tailnetError, 50)})`;
        else if (!view.network)
            onlineText = 'Tailnet · Not found';
        else if (view.network.online)
            onlineText = 'Tailnet · Online';
        else {
            const when = relativeTime(view.network.lastSeen);
            onlineText = `Tailnet · Offline${when ? ` · last seen ${when}` : ''}`;
        }
        this._setInfoItem(view.onlineItem, onlineText);

        const data = view.data;
        const info = view.info;
        if (view.reachable && data?.comin && info) {
            this._setInfoItem(
                view.statusItem,
                `${PHASE_STATUS_LABELS[info.phase] ?? PHASE_STATUS_LABELS.offline}${
                    ['evaluating', 'building', 'deploying'].includes(info.phase)
                        ? ` ${info.branch}`
                        : ''
                }`
            );

            if (info.commit) {
                this._setInfoItem(
                    view.detailItem,
                    `${info.branch} @ ${truncate(info.commit, 7)}`
                );
                this._setInfoItem(view.subjectItem, truncate(info.subject, 64));
            } else {
                this._setInfoItem(view.detailItem, '');
                this._setInfoItem(view.subjectItem, '');
            }

            this._setInfoItem(view.deployItem, info.deploymentText);
            this._setInfoItem(
                view.errorItem,
                info.error ? `Error: ${truncate(info.error, 120)}` : ''
            );

            applyDetailsView(
                view.details,
                {
                    uptime_seconds: data.uptime_seconds,
                    load: data.load,
                    memory: data.memory,
                },
                data.failed_units,
                data.journal_tail,
                info.needReboot
            );

            view.commitUrl = info.commitUrl;
        } else {
            const statusText = view.reachable && data?.comin_error
                ? 'Comin · Unavailable'
                : `${PHASE_STATUS_LABELS.offline}`;
            this._setInfoItem(view.statusItem, statusText);
            this._setInfoItem(view.detailItem, '');
            this._setInfoItem(view.subjectItem, '');
            this._setInfoItem(view.deployItem, '');
            const error = data?.comin_error || view.error;
            this._setInfoItem(
                view.errorItem,
                error && view.reachable ? `Error: ${truncate(error, 120)}` : ''
            );
            clearDetailsView(view.details);
            view.commitUrl = '';
        }

        view.openItem.visible = Boolean(view.commitUrl);
        this._setActionEnabled(view.openItem, Boolean(view.commitUrl));
    }

    _openUrl(url) {
        if (!url)
            return;
        try {
            Gio.AppInfo.launch_default_for_uri(url, null);
        } catch (error) {
            console.error(`comin-status: failed to open ${url}: ${error}`);
        }
    }

    async _capture(argv) {
        if (this._destroyed)
            return '';
        try {
            const proc = Gio.Subprocess.new(
                argv,
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE
            );
            const [stdout] = await proc.communicate_utf8_async(null, this._cancellable);
            return stdout ?? '';
        } catch {
            return '';
        }
    }

    async _pollLocalDetails() {
        if (this._destroyed || this._pollingDetails)
            return;

        this._pollingDetails = true;
        try {
            const [failedOutput, journalOutput] = await Promise.all([
                this._capture([
                    SYSTEMCTL,
                    'list-units',
                    '--failed',
                    '--no-legend',
                    '--plain',
                    '--no-pager',
                ]),
                this._capture([
                    JOURNALCTL,
                    '-u',
                    'comin',
                    '-n',
                    '40',
                    '--no-pager',
                    '-o',
                    'cat',
                ]),
            ]);
            if (this._destroyed)
                return;

            this._applyLocalDetails({
                system: readLocalSystem(),
                failed_units: parseFailedUnits(failedOutput),
                journal_tail: journalOutput
                    .split('\n')
                    .map(line => line.trim())
                    .filter(Boolean),
            });
        } finally {
            this._pollingDetails = false;
        }
    }

    async _refreshTailnet() {
        if (this._destroyed || this._tailnetPolling)
            return;

        this._tailnetPolling = true;
        try {
            const binary = findTailscaleBinary();
            if (!binary)
                throw new Error('tailscale CLI not found');

            const proc = Gio.Subprocess.new(
                [binary, 'status', '--json'],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE
            );
            const [stdout] = await proc.communicate_utf8_async(null, this._cancellable);
            if (this._destroyed)
                return;
            if (!proc.get_successful())
                throw new Error('tailscale status failed');
            if (!stdout)
                throw new Error('tailscale status returned no output');

            const status = JSON.parse(stdout);
            if (status.BackendState && status.BackendState !== 'Running')
                throw new Error(`tailscale is ${status.BackendState}`);

            const peers = new Map();
            for (const peer of Object.values(status.Peer ?? {})) {
                const ips = peer.TailscaleIPs ?? [];
                const ipv4 = ips.find(ip => !String(ip).includes(':')) ?? null;
                const names = new Set([
                    peer.HostName,
                    String(peer.DNSName ?? '').split('.')[0],
                ]);
                const entry = {
                    online: Boolean(peer.Online),
                    lastSeen: peer.LastSeen ?? '',
                    ipv4,
                };
                for (const name of names) {
                    if (name)
                        peers.set(String(name).toLowerCase(), entry);
                }
            }

            this._tailnetPeers = peers;
            this._tailnetError = null;
        } catch (error) {
            if (!this._destroyed) {
                this._tailnetError = error?.message ?? String(error);
                this._tailnetPeers = new Map();
            }
        } finally {
            this._tailnetPolling = false;
        }
    }

    async _fetchHost(view) {
        view.network = null;
        view.tailnetError = this._tailnetError;
        view.reachable = false;
        view.data = null;
        view.info = null;
        view.error = null;

        if (this._tailnetError) {
            view.error = this._tailnetError;
            return;
        }

        const peer = this._tailnetPeers.get(view.name.toLowerCase());
        if (!peer) {
            view.error = 'host not found on tailnet';
            return;
        }

        view.network = peer;
        if (!peer.online) {
            view.error = 'host is offline on tailnet';
            return;
        }
        if (!peer.ipv4) {
            view.error = 'no tailnet IPv4 address';
            return;
        }

        const url = `http://${peer.ipv4}:${STATUS_PORT}/status`;
        try {
            const message = Soup.Message.new('GET', url);
            const bytes = await this._session.send_and_read_async(
                message,
                GLib.PRIORITY_DEFAULT,
                this._cancellable
            );
            if (this._destroyed)
                return;
            if (message.get_status() !== Soup.Status.OK)
                throw new Error(`HTTP ${message.get_status()}`);

            const data = JSON.parse(decodeText(bytes.get_data()));
            view.data = data;
            view.reachable = true;
            if (data?.comin)
                view.info = deriveStatus(data.comin);
        } catch (error) {
            if (!this._destroyed) {
                view.reachable = false;
                view.data = null;
                view.info = null;
                view.error = error?.message ?? String(error);
            }
        }
    }

    async _pollRemote() {
        if (this._destroyed || this._pollingRemote)
            return;

        this._pollingRemote = true;
        try {
            await this._refreshTailnet();
            if (this._destroyed)
                return;

            const hosts = [...this._hosts.values()];
            await Promise.allSettled(hosts.map(view => this._fetchHost(view)));
            if (this._destroyed)
                return;

            for (const view of hosts)
                this._applyHostView(view);
        } finally {
            this._pollingRemote = false;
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
        for (const [name, id] of [
            ['_timeoutId', this._timeoutId],
            ['_remoteTimeoutId', this._remoteTimeoutId],
            ['_detailsTimeoutId', this._detailsTimeoutId],
        ]) {
            if (id) {
                GLib.source_remove(id);
                this[name] = 0;
            }
        }
        this._cancellable?.cancel();
        this._cancellable = null;
        if (this._session) {
            if (typeof this._session.abort === 'function')
                this._session.abort();
            this._session = null;
        }
    }
});

export default class CominStatusExtension extends Extension {
    enable() {
        this._indicator = new CominIndicator();
        Main.panel.addToStatusArea(this.metadata.uuid, this._indicator);
    }

    disable() {
        this._indicator?.destroy();
        this._indicator = null;
    }
}
