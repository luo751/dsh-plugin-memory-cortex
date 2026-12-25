/**
 * dsh-memory-cortex — DSH Browser Client Module
 * Embeds the plain-language bilingual Memory Management Panel directly inside DSH:
 *   1. Left Sidebar entry ("AI 记忆") + full-height main pane
 *   2. Settings section ("AI 记忆备忘录")
 * Zero separate browser tab required.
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

    function BrainIcon(props) {
      var size = (props && props.size) || 16
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.8,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
        },
        h('path', {
          d: 'M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z',
        }),
        h('path', {
          d: 'M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z',
        }),
        h('path', { d: 'M12 5v14' }),
      )
    }

    function MemoryEmbeddedPanel(props) {
      var fullPage = Boolean(props && props.fullPage)
      var loadedState = react.useState(false)
      var loaded = loadedState[0]
      var setLoaded = loadedState[1]
      var iframeRef = typeof react.useRef === 'function' ? react.useRef(null) : { current: null }

      var theme = detectHostTheme()
      var query = '?embedded=1' + (theme ? '&theme=' + theme : '')
      var src = resolvePanelUrl(query)

      if (typeof react.useEffect === 'function') {
        react.useEffect(function () {
          if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') return
          var sendTheme = function () {
            try {
              var next = detectHostTheme()
              if (next && iframeRef.current && iframeRef.current.contentWindow) {
                iframeRef.current.contentWindow.postMessage(
                  { type: 'dsh-memory-cortex:theme', theme: next },
                  typeof location !== 'undefined' ? location.origin : '*',
                )
              }
            } catch (e) { /* ignore */ }
          }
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
        height: fullPage ? '100vh' : 'min(78vh, 820px)',
        minHeight: fullPage ? '560px' : '540px',
        overflow: 'hidden',
        borderRadius: fullPage ? '0' : '12px',
        border: fullPage ? 'none' : '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.18))',
        background: 'var(--dsw-alias-bg-layer-1, transparent)',
        boxSizing: 'border-box',
      }

      var iframeStyle = {
        width: '100%',
        height: '100%',
        border: 'none',
        display: 'block',
        background: 'transparent',
        opacity: loaded ? 1 : 0,
        transition: 'opacity 160ms ease',
      }

      var loadingStyle = {
        position: 'absolute',
        inset: 0,
        display: loaded ? 'none' : 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: '13px',
        color: 'var(--dsw-alias-label-tertiary, #78716c)',
        pointerEvents: 'none',
      }

      return h(
        'div',
        { style: containerStyle },
        h('div', { style: loadingStyle }, '正在打开 AI 记忆备忘录…'),
        h('iframe', {
          ref: iframeRef,
          src: src,
          title: 'AI 记忆备忘录',
          style: iframeStyle,
          onLoad: function () {
            setLoaded(true)
          },
        }),
      )
    }

    var name = PANEL_ID
    var inject = ['slots']

    function apply(ctx) {
      if (!ctx || !ctx.slots || typeof ctx.slots.inject !== 'function') return

      var disposers = []

      // Entry 1: Left sidebar shortcut + full-height main pane
      try {
        var offSidebar = ctx.slots.inject('sidebar.panellist', function () {
          var offMain = ctx.slots.register(
            { name: 'main', key: PANEL_ID },
            function () {
              return h(MemoryEmbeddedPanel, { fullPage: true })
            },
          )
          var offRow = ctx.slots.register(
            {
              name: 'sidebar.panellist',
              id: PANEL_ID,
              order: 2,
              label: 'AI 记忆',
            },
            function (owner) {
              return h(BrainIcon, { size: (owner && owner.size) || 16 })
            },
          )
          return function () {
            try { if (typeof offRow === 'function') offRow() } catch (e) { /* ignore */ }
            try { if (typeof offMain === 'function') offMain() } catch (e) { /* ignore */ }
          }
        })
        if (typeof offSidebar === 'function') disposers.push(offSidebar)
      } catch (e) {
        /* Host may not expose sidebar.panellist — continue gracefully */
      }

      // Entry 2: Settings dialog section
      try {
        var offSettings = ctx.slots.inject('settings.section', function () {
          return ctx.slots.register(
            {
              name: 'settings.section',
              id: 'memory-cortex',
              order: 26,
              label: 'AI 记忆备忘录',
            },
            function () {
              return h(MemoryEmbeddedPanel, { fullPage: false })
            },
          )
        })
        if (typeof offSettings === 'function') disposers.push(offSettings)
      } catch (e) {
        /* Host may not expose settings.section — continue gracefully */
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
