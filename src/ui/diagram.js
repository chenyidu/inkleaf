// Keep Mermaid marker IDs and embedded styles isolated from the document.
const openDiagram = (() => {
  const stage = $('#diagramStage')
  const canvas = $('#diagramCanvas')
  const shadow = canvas.attachShadow({ mode: 'open' })
  const sheet = $('#diagramStyles').cloneNode()
  sheet.removeAttribute('id')
  shadow.append(sheet)

  let aspect, width, height, scale, x, y, drag, natural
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
    if (!aspect) return
    width = Math.max(
      1,
      Math.min(
        natural || Infinity,
        stage.clientWidth - 40,
        (stage.clientHeight - 40) * aspect,
      ),
    )
    height = width / aspect
    const math = canvas.querySelector('.inspectMath')
    if (math?.dataset.naturalWidth)
      math.style.transform =
        'scale(' + width / Number(math.dataset.naturalWidth) + ')'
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

  const clear = () => {
    drag = null
    shadow.replaceChildren(sheet)
    canvas.replaceChildren()
    aspect = natural = 0
  }
  const originalSize = () => {
    scale = natural / width
    x = y = 0
    paint()
  }
  function media(node, w, h) {
    clear()
    canvas.append(node)
    shadow.append(document.createElement('slot'))
    natural = w
    aspect = w / h
    fit()
  }
  function diagram(original) {
    clear()
    const box = original.viewBox.baseVal
    aspect =
      (box.width || original.clientWidth || 1) /
      (box.height || original.clientHeight || 1)
    const svg = original.cloneNode(true)
    svg.style.width = svg.style.height = '100%'
    svg.style.maxWidth = 'none'
    svg.style.display = 'block'
    shadow.replaceChildren(sheet, svg)
    fit()
  }
  return { diagram, media, fit, clear, originalSize, zoom }
})()
