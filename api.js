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
    if (options.body && !(options.body instanceof FormData)) headers.set('Content-Type', 'application/json')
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

  put(path, body) {
    return this.request(path, { method: 'PUT', body: JSON.stringify(body) })
  },

  patch(path, body) {
    return this.request(path, { method: 'PATCH', body: JSON.stringify(body) })
  },

  delete(path) {
    return this.request(path, { method: 'DELETE' })
  },
}
