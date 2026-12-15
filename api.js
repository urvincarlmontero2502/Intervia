const localHost = ['localhost', '127.0.0.1'].includes(window.location.hostname)
window.API_BASE_URL = window.INTERVIA_API_BASE_URL
  || (localHost || window.location.protocol === 'file:' ? 'http://localhost:5000/api' : `${window.location.origin}/api`)
window.API_BASE_URL = window.API_BASE_URL.replace(/\/+$/, '')

window.InterviaAPI = {
  getSession() {
    try {
      return JSON.parse(localStorage.getItem('interviaSession') || 'null')
    } catch {
      this.clearSession()
      return null
    }
  },

  getToken() {
    return this.getSession()?.token ?? null
  },

  setSession(session) {
    localStorage.setItem('interviaSession', JSON.stringify(session))
  },

  clearSession() {
    localStorage.removeItem('interviaSession')
  },

  async request(path, options = {}) {
    const headers = new Headers(options.headers || {})
    if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json')
    }
    const token = this.getToken()
    if (token) headers.set('Authorization', `Bearer ${token}`)

    let response
    try {
      response = await fetch(`${window.API_BASE_URL}${path}`, { ...options, headers })
    } catch {
      throw new Error('Could not reach Intervia. Check the API server and try again.')
    }

    const payload = await response.json().catch(() => ({}))
    if (!response.ok) {
      if (response.status === 401) {
        this.clearSession()
        if (window.location.pathname.endsWith('/home.html')) window.location.replace('index.html')
      }
      throw new Error(payload.message || payload.error || `Request failed (${response.status})`)
    }
    return payload
  },

  get(path) {
    return this.request(path)
  },

  post(path, body) {
    return this.request(path, { method: 'POST', body: JSON.stringify(body) })
  },

  upload(path, file) {
    return this.request(path, {
      method: 'POST',
      body: file,
      headers: { 'Content-Type': file.type },
    })
  },

  put(path, body) {
    return this.request(path, { method: 'PUT', body: JSON.stringify(body) })
  },

  patch(path, body) {
    return this.request(path, { method: 'PATCH', body: JSON.stringify(body) })
  },

  delete(path, body) {
    return this.request(path, { method: 'DELETE', ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  },
}

window.InterviaUI = {
  notify(message, type = 'info', options = {}) {
    const level = ['success', 'warning', 'error', 'info'].includes(type) ? type : 'info'
    let stack = document.querySelector('.app-notice-stack')
    if (!stack) {
      stack = document.createElement('div')
      stack.className = 'app-notice-stack'
      stack.setAttribute('aria-live', 'polite')
      stack.setAttribute('aria-relevant', 'additions')
      document.body.append(stack)
    }

    const notice = document.createElement('section')
    notice.className = `app-notice app-notice--${level}`
    notice.setAttribute('role', level === 'warning' || level === 'error' ? 'alert' : 'status')

    const icon = document.createElement('span')
    icon.className = 'app-notice__icon'
    icon.setAttribute('aria-hidden', 'true')
    icon.textContent = { success: '✓', warning: '!', error: '!', info: 'i' }[level]

    const copy = document.createElement('p')
    copy.className = 'app-notice__message'
    copy.textContent = String(message)

    const close = document.createElement('button')
    close.className = 'app-notice__close'
    close.type = 'button'
    close.setAttribute('aria-label', 'Dismiss notification')
    close.textContent = '×'
    close.addEventListener('click', dismiss)

    function dismiss() {
      notice.classList.remove('is-visible')
      window.setTimeout(() => notice.remove(), 180)
    }

    notice.append(icon, copy, close)
    stack.append(notice)
    requestAnimationFrame(() => notice.classList.add('is-visible'))

    const duration = options.duration ?? (level === 'error' ? 8000 : 5000)
    if (duration > 0) window.setTimeout(dismiss, duration)
  },

  confirm(message, options = {}) {
    return new Promise((resolve) => {
      const dialog = document.createElement('dialog')
      dialog.className = 'app-confirm-dialog'
      dialog.setAttribute('aria-labelledby', 'app-confirm-title')
      dialog.setAttribute('aria-describedby', 'app-confirm-message')

      const title = document.createElement('h2')
      title.id = 'app-confirm-title'
      title.textContent = options.title || 'Please confirm'

      const description = document.createElement('p')
      description.id = 'app-confirm-message'
      description.textContent = String(message)

      const actions = document.createElement('div')
      actions.className = 'app-confirm-dialog__actions'

      const cancel = document.createElement('button')
      cancel.className = 'app-confirm-dialog__button app-confirm-dialog__button--cancel'
      cancel.type = 'button'
      cancel.textContent = options.cancelLabel || 'Cancel'

      const accept = document.createElement('button')
      accept.className = `app-confirm-dialog__button${options.danger ? ' app-confirm-dialog__button--danger' : ' app-confirm-dialog__button--accept'}`
      accept.type = 'button'
      accept.textContent = options.confirmLabel || 'Continue'

      actions.append(cancel, accept)
      dialog.append(title, description, actions)
      document.body.append(dialog)

      let settled = false
      const finish = (accepted) => {
        if (settled) return
        settled = true
        if (dialog.open) dialog.close()
        dialog.remove()
        resolve(accepted)
      }

      cancel.addEventListener('click', () => finish(false))
      accept.addEventListener('click', () => finish(true))
      dialog.addEventListener('cancel', (event) => {
        event.preventDefault()
        finish(false)
      })
      dialog.addEventListener('click', (event) => {
        if (event.target === dialog) finish(false)
      })

      dialog.showModal()
      cancel.focus()
    })
  },
}
