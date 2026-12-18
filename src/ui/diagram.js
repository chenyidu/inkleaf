// Keep Mermaid marker IDs and embedded styles isolated from the document.
const openDiagram = (() => {
  const viewer = $('#diagramViewer')
  const stage = $('#diagramStage')
  const canvas = $('#diagramCanvas')
  const shadow = canvas.attachShadow({ mode: 'open' })
  const sheet = $('#diagramStyles').cloneNode()
  sheet.removeAttribute('id')
  shadow.append(sheet)

  let aspect, width, height, scale, x, y, drag
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n))
  function paint() {
    // Always leave part of the diagram within reach.
    const limitX = Math.max(0, (stage.clientWidth + width * scale) / 2 - 48)
    const limitY = Math.max(0, (stage.clientHeight + height * scale) / 2 - 48)
    x = clamp(x, -limitX, limitX)
    y = clamp(y, -limitY, limitY)
    const left = (stage.clientWidth - width * scale) / 2 + x
    const top = (stage.clientHeight - height * scale) / 2 + y
    canvas.style.transform = `translate(${left}px,${top}px) scale(${scale})`
    $('#diagramScale').value = Math.round(scale * 100) + '%'
    $('#diagramOut').disabled = scale <= 0.25
    $('#diagramIn').disabled = scale >= 16
  }
  function fit() {
    width = Math.min(stage.clientWidth - 40, (stage.clientHeight - 40) * aspect)
    height = width / aspect
    canvas.style.width = width + 'px'
    canvas.style.height = height + 'px'
    scale = 1
    x = y = 0
    paint()
  }
  function zoom(factor, cx = 0, cy = 0) {
    const next = clamp(scale * factor, 0.25, 16)
    x = cx + ((x - cx) * next) / scale
    y = cy + ((y - cy) * next) / scale
    scale = next
    paint()
  }
  stage.onwheel = (event) => {
    event.preventDefault()
    const rect = stage.getBoundingClientRect()
    zoom(
      event.deltaY < 0 ? 1.2 : 1 / 1.2,
      event.clientX - rect.left - rect.width / 2,
      event.clientY - rect.top - rect.height / 2,
    )
  }
  stage.onpointerdown = (event) => {
    if (event.button !== 0 || !event.isPrimary) return
    event.preventDefault()
    stage.setPointerCapture(event.pointerId)
    drag = { x: event.clientX - x, y: event.clientY - y }
  }
  stage.onpointermove = (event) => {
    if (!drag || !stage.hasPointerCapture(event.pointerId)) return
    x = event.clientX - drag.x
    y = event.clientY - drag.y
    paint()
  }
  stage.onlostpointercapture = () => {
    drag = null
  }
  $('#diagramIn').onclick = () => zoom(1.25)
  $('#diagramOut').onclick = () => zoom(0.8)
  $('#diagramFit').onclick = fit
  $('#diagramClose').onclick = () => viewer.close()
  viewer.onkeydown = (event) => {
    if (['+', '=', '-', '0'].includes(event.key)) {
      event.preventDefault()
      if (event.key === '0') fit()
      else zoom(event.key === '-' ? 0.8 : 1.25)
    }
  }
  viewer.onclose = () => {
    if (viewer.open) return
    drag = null
    shadow.querySelector('svg')?.remove()
    window.removeEventListener('resize', fit)
  }
  return (original) => {
    const box = original.viewBox.baseVal
    aspect =
      (box.width || original.clientWidth || 1) /
      (box.height || original.clientHeight || 1)
    const svg = original.cloneNode(true)
    svg.style.width = svg.style.height = '100%'
    svg.style.maxWidth = 'none'
    svg.style.display = 'block'
    shadow.replaceChildren(sheet, svg)
    viewer.showModal()
    fit()
    window.addEventListener('resize', fit)
  }
})()
