Vendored CPU inference fallback from
[Inkling](https://github.com/zidankazi/inkling), MIT licensed, at commit
`47d502b2884b457eaf66eab079feabaa169a8df1`.

Only the CPU path and model weights are included. See `LICENSE` in this
directory. The primary highlighter is `gpu-lexer`; this fallback is used when
WebGPU is unavailable.
