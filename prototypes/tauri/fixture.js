const rich = location.search.includes('yuanbao')
const field = document.querySelector(rich ? '.ql-editor' : 'textarea')
document.querySelector(rich ? 'textarea' : '.ql-container').remove()
document.querySelector('button').onclick = () => {
  const content = rich ? field.innerText : field.value
  const result = document.querySelector('#result')
  result.textContent = content
  result.dataset.count = String(Number(result.dataset.count || 0) + 1)
  if (rich) field.textContent = ''
  else field.value = ''
}
