const React = require('react')
const h = React.createElement

/** 简易 SVG 图标（不依赖系统字体） */
const ICONS = {
  spark: ['M8 1.6l1.9 4.5 4.5 1.9-4.5 1.9L8 14.4l-1.9-4.5L1.6 8l4.5-1.9z'],
  shield: ['M8 1.6l5 1.9v4c0 3.1-2.1 5.2-5 6.5-2.9-1.3-5-3.4-5-6.5V3.5z'],
  bolt: ['M9 1.5L3 9h4.5L6.5 14.5 13 7H8.5L9 1.5z'],
  refresh: ['M13.5 8a5.5 5.5 0 1 1-1.6-3.9', 'M13.5 2.5v3h-3'],
  check: ['M3 8.2l3.1 3.1L13 4.5'],
  stop: ['M4.5 4.5h7v7h-7z'],
  close: ['M4 4l8 8', 'M12 4l-8 8'],
  download: ['M8 2.5v7.5', 'M5 7l3 3 3-3', 'M3 12.8h10'],
}

function Icon(props) {
  const paths = ICONS[props.name] || ICONS.spark
  const size = props.size || 14
  return h('svg', {
    width: size,
    height: size,
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.55,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    className: props.className || '',
    'aria-hidden': true,
    style: props.style,
  }, ...paths.map((d, i) => h('path', { key: i, d })))
}

/** 故障隔离边界：任一界面块异常只显示降级提示，绝不拖垮 DSH 宿主 */
class SafeBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false, message: '' }
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, message: String(error?.message || error || '渲染异常') }
  }
  componentDidCatch() {}
  render() {
    if (this.state.hasError) {
      return h('div', { className: 'ab-fallback' },
        `反重力大脑界面块已安全降级（${this.props.label || '组件'}）：${this.state.message}`,
      )
    }
    return this.props.children
  }
}

function wrapSafe(label, element) {
  return h(SafeBoundary, { label }, element)
}
