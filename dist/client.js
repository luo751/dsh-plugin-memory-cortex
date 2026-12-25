/**
 * dsh-memory-cortex — DSH Browser Client Module
 * Embeds the plain-language bilingual Memory Management Panel exclusively inside
 * the plugin's own Settings tab ("插件 → 我的 → dsh-memory-cortex → 设置"),
 * without adding extra entries to the left sidebar or global Settings menu.
 * Falls back to `settings.plugin.item` only on legacy DSH hosts without `plugins.bundle.config`.
 */
window.__ModuleLoader__.load({
  id: 'dsh-memory-cortex',
  factory: function (require) {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    var react = require('react')
    var h = react.createElement

    var PANEL_ID = 'dsh-memory-cortex'
    var MOUNT_PATH = '/dsh-memory-cortex'

    var HOST_TOKEN_KEYS = [
      '--dsw-alias-bg-base',
      '--dsw-alias-bg-layer-1',
      '--dsw-alias-bg-layer-2',
      '--dsw-alias-border-l2',
      '--dsw-alias-border-l3',
      '--dsw-alias-label-primary',
      '--dsw-alias-label-secondary',
      '--dsw-alias-label-tertiary',
      '--dsw-alias-interactive-bg-hover',
      '--dsw-alias-state-business-primary',
      '--dsw-alias-state-error-primary',
    ]

    var mountPrefix = (function () {
      try {
        var p = String((typeof location !== 'undefined' && location.pathname) || '/')
        var idx = p.lastIndexOf(MOUNT_PATH)
        if (idx >= 0) return p.slice(0, idx)
        while (p.length > 1 && p.charAt(p.length - 1) === '/') p = p.slice(0, -1)
        return p === '/' ? '' : p
      } catch (e) {
        return ''
      }
    })()

    function withBase(path) {
      var s = String(path == null ? '' : path)
      if (s.charAt(0) !== '/') return s
      return mountPrefix + s
    }

    function resolvePanelUrl(query) {
      try {
        if (typeof document !== 'undefined' && document.baseURI) {
          var u = new URL('dsh-memory-cortex/' + (query || ''), document.baseURI)
          return u.pathname + u.search
        }
      } catch (e) {
        /* fall back to mountPrefix */
      }
      return withBase(MOUNT_PATH + '/' + (query || ''))
    }

    function detectHostTheme() {
      try {
        if (typeof document === 'undefined') return ''
        var root = document.documentElement
        var dt = root.getAttribute('data-theme')
        if (dt === 'dark' || dt === 'light') return dt
        if (root.classList && root.classList.contains('dark')) return 'dark'
        if (root.classList && root.classList.contains('light')) return 'light'
      } catch (e) {
        /* ignore */
      }
      return ''
    }

    function readHostTokens() {
      var out = {}
      try {
        if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') return out
        var cs = getComputedStyle(document.documentElement)
        for (var i = 0; i < HOST_TOKEN_KEYS.length; i++) {
          var k = HOST_TOKEN_KEYS[i]
          var v = cs.getPropertyValue(k)
          if (v && v.trim()) out[k] = v.trim()
        }
      } catch (e) {
        /* ignore */
      }
      return out
    }

    function MemoryEmbeddedPanel() {
      var loadedState = react.useState(false)
      var loaded = loadedState[0]
      var setLoaded = loadedState[1]
      var iframeRef = typeof react.useRef === 'function' ? react.useRef(null) : { current: null }

      var theme = detectHostTheme()
      var query = '?embedded=1' + (theme ? '&theme=' + theme : '')
      var src = resolvePanelUrl(query)

      var sendTheme = function () {
        try {
          if (iframeRef.current && iframeRef.current.contentWindow) {
            iframeRef.current.contentWindow.postMessage(
              {
                type: 'dsh-memory-cortex:theme',
                theme: detectHostTheme(),
                tokens: readHostTokens(),
              },
              typeof location !== 'undefined' ? location.origin : '*',
            )
          }
        } catch (e) {
          /* ignore */
        }
      }

      if (typeof react.useEffect === 'function') {
        react.useEffect(function () {
          if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') return
          var observer = new MutationObserver(sendTheme)
          observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] })
          return function () {
            try { observer.disconnect() } catch (e) { /* ignore */ }
          }
        }, [])
      }

      var containerStyle = {
        position: 'relative',
        width: '100%',
        height: 'calc(100vh - 140px)',
        minHeight: '480px',
        marginTop: '0',
        overflow: 'hidden',
        borderRadius: '0',
        border: 'none',
        background: 'transparent',
        boxSizing: 'border-box',
      }

      var iframeStyle = {
        width: '100%',
        height: '100%',
        border: 'none',
        display: 'block',
        background: 'transparent',
        opacity: loaded ? 1 : 0,
        transition: 'opacity 140ms ease',
      }

      var loadingStyle = {
        position: 'absolute',
        inset: 0,
        display: loaded ? 'none' : 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: '13px',
        color: 'var(--dsw-alias-label-tertiary, #717680)',
        pointerEvents: 'none',
      }

      return h(
        'div',
        { style: containerStyle },
        h('div', { style: loadingStyle }, '正在加载…'),
        h('iframe', {
          ref: iframeRef,
          src: src,
          title: '记忆管理',
          style: iframeStyle,
          onLoad: function () {
            setLoaded(true)
            sendTheme()
          },
        }),
      )
    }

    var name = PANEL_ID
    var inject = ['slots']

    function apply(ctx) {
      if (!ctx || !ctx.slots || typeof ctx.slots.inject !== 'function') return

      var disposers = []
      var hasBundleConfig = false

      // Primary (DSH 0.3.x / 0.4.0+): Plugins -> My Plugins -> dsh-memory-cortex -> Settings tab
      try {
        var offBundleConfig = ctx.slots.inject('plugins.bundle.config', function () {
          hasBundleConfig = true
          return ctx.slots.register(
            { name: 'plugins.bundle.config', key: PANEL_ID },
            function (ownerProps) {
              if (ownerProps && ownerProps.view === 'summary') return null
              return h(MemoryEmbeddedPanel, { fullPage: false })
            },
          )
        })
        if (typeof offBundleConfig === 'function') disposers.push(offBundleConfig)
      } catch (e) {
        /* Host may not expose plugins.bundle.config — fall back below */
      }

      // Legacy fallback (DSH 0.2.x without plugins.bundle.config)
      try {
        var offPluginItem = ctx.slots.inject('settings.plugin.item', function () {
          if (hasBundleConfig) return function () {}
          return ctx.slots.register(
            { name: 'settings.plugin.item', key: PANEL_ID },
            function () {
              return h(MemoryEmbeddedPanel, { fullPage: false })
            },
          )
        })
        if (typeof offPluginItem === 'function') disposers.push(offPluginItem)
      } catch (e) {
        /* ignore */
      }

      if (typeof ctx.effect === 'function') {
        ctx.effect(function () {
          return function () {
            for (var i = disposers.length - 1; i >= 0; i--) {
              try { disposers[i]() } catch (e) { /* ignore */ }
            }
          }
        })
      }
    }

    exports.name = name
    exports.inject = inject
    exports.apply = apply
    exports.MemoryEmbeddedPanel = MemoryEmbeddedPanel
    exports.default = { name: name, inject: inject, apply: apply }
    return module.exports
  },
})
