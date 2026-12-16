const api = window.InterviaAPI

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character])
}

function imageUrl(path) {
  if (!path) return ''
  return /^https?:\/\//i.test(path) ? path : `/${String(path).replace(/^\/+/, '')}`
}

function priceLabel(product) {
  return `₱${Number(product.price_per_unit).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/${escapeHtml(product.unit)}`
}

async function loadFrontProducts(search = '') {
  const grid = document.getElementById('featured-grid')
  if (!grid) return
  grid.innerHTML = '<p class="product-loading">Loading fresh harvests…</p>'

  try {
    const query = search ? `?search=${encodeURIComponent(search)}` : ''
    const { products } = await api.get(`/products${query}`)
    grid.innerHTML = products.length
      ? products.slice(0, 6).map((product) => `
        <article class="product-card">
          <div class="card-img-container" data-image="${escapeHtml(imageUrl(product.image_url))}" data-name="${escapeHtml(product.name)}" style="cursor:zoom-in;">
            <img src="${escapeHtml(imageUrl(product.image_url))}" alt="${escapeHtml(product.name)}" class="product-img">
            <div class="location-tag">${escapeHtml(product.farmer?.municipality || product.farmer?.full_name || '')}</div>
          </div>
          <div class="card-name">${escapeHtml(product.name)}</div>
          <div class="card-seller">By ${escapeHtml(product.farmer?.full_name || 'Local farmer')} · <span class="cat-label">${escapeHtml(product.category)}</span></div>
          <div class="card-price">${priceLabel(product)}</div>
          <button class="btn-buy" type="button" data-buy-product="${escapeHtml(product.id)}">Order Fresh</button>
        </article>`).join('')
      : '<p class="product-loading">No products match your search yet.</p>'
    grid.querySelectorAll('[data-buy-product]').forEach((button) => {
      button.addEventListener('click', () => {
        if (api.getToken()) window.location.href = 'home.html'
        else openModal('loginModal')
      })
    })
    grid.querySelectorAll('.card-img-container[data-image]').forEach((container) => {
      container.addEventListener('click', () => inspectImage(container.dataset.image, container.dataset.name))
    })
    if (window.lucide) window.lucide.createIcons()
  } catch (error) {
    grid.innerHTML = `<p class="product-loading">${escapeHtml(error.message)}</p>`
  }
}

function openModal(modalId) {
  const modal = document.getElementById(modalId)
  if (modal) modal.style.display = 'flex'
  document.body.style.overflow = 'hidden'
  if (window.lucide) window.lucide.createIcons()
}

function closeModal(modalId) {
  const modal = document.getElementById(modalId)
  if (modal) modal.style.display = 'none'
  document.body.style.overflow = 'auto'
}

function openSignupFromLogin() {
  closeModal('loginModal')
  openModal('signupModal')
}

function openLoginFromSignup() {
  closeModal('signupModal')
  openModal('loginModal')
}

async function submitAuthForm(form, path, body, loadingText) {
  const button = form.querySelector('[type="submit"]')
  const originalText = button.textContent
  button.disabled = true
  button.textContent = loadingText
  try {
    const session = await api.post(path, body)
    if (session.requiresEmailConfirmation) {
      window.InterviaUI.notify(session.message, 'info', { duration: 0 })
      closeModal('signupModal')
      return
    }
    if (!session.token) throw new Error('Sign-in did not return an access token')
    api.setSession(session)
    window.location.href = 'home.html'
  } catch (error) {
    window.InterviaUI.notify(error.message, 'error')
  } finally {
    button.disabled = false
    button.textContent = originalText
  }
}

function clearOAuthSignupState() {
  sessionStorage.removeItem('interviaOAuthSignupRole')
  sessionStorage.removeItem('interviaOAuthSignupPhone')
  sessionStorage.removeItem('interviaGoogleSignupRole')
  sessionStorage.removeItem('interviaGoogleSignupPhone')
}

async function completeOAuthSignIn() {
  if (!window.InterviaAuth?.isOAuthCallback()) return

  try {
    const authSession = await window.InterviaAuth.getSession()
    if (!authSession) throw new Error('The social provider did not return an authenticated session')

    const session = {
      token: authSession.access_token,
      refreshToken: authSession.refresh_token,
      expiresAt: authSession.expires_at,
    }
    api.setSession(session)
    const role = sessionStorage.getItem('interviaOAuthSignupRole')
      || sessionStorage.getItem('interviaGoogleSignupRole')
      || 'customer'
    const phone = sessionStorage.getItem('interviaOAuthSignupPhone')
      || sessionStorage.getItem('interviaGoogleSignupPhone')
    const { user } = await api.post('/auth/complete-oauth-profile', { role, ...(phone ? { phone } : {}) })
    api.setSession({ ...session, user })
    clearOAuthSignupState()
    window.location.replace('home.html')
  } catch (error) {
    api.clearSession()
    clearOAuthSignupState()
    const { error: signOutError } = await window.InterviaSupabaseClient?.auth.signOut({ scope: 'local' }) || {}
    if (signOutError) console.error('Could not clear the incomplete social sign-in session', signOutError)
    window.InterviaUI.notify(error.message, 'error')
  }
}

async function startOAuthSignIn(button) {
  const { oauthProvider: provider, oauthFlow: flow } = button.dataset
  if (!window.InterviaAuth) {
    window.InterviaUI.notify('Social sign-in could not be initialized. Check the Supabase frontend configuration.', 'error')
    return
  }

  if (flow === 'signup') {
    const form = document.getElementById('signupForm')
    const phoneField = form?.elements.namedItem('phone')
    if (phoneField) phoneField.value = phoneField.value.replace(/\D/g, '')
    if (!phoneField || !/^[0-9]{11}$/.test(phoneField.value)) {
      window.InterviaUI.notify('Enter a phone number using exactly 11 digits before continuing with social sign-in.', 'warning')
      phoneField?.focus()
      return
    }
    const role = form.elements.namedItem('role').value || 'customer'
    sessionStorage.setItem('interviaOAuthSignupRole', role)
    sessionStorage.setItem('interviaOAuthSignupPhone', phoneField.value)
  } else {
    clearOAuthSignupState()
  }

  button.disabled = true
  try {
    await window.InterviaAuth.signInWithProvider(provider)
  } catch (error) {
    clearOAuthSignupState()
    window.InterviaUI.notify(error.message, 'error')
    button.disabled = false
  }
}

function handleLogin(event) {
  event.preventDefault()
  const form = event.currentTarget
  return submitAuthForm(form, '/auth/login', {
    email: form.elements.namedItem('email').value.trim(),
    password: form.elements.namedItem('password').value,
  }, 'Signing in…')
}

function handleSignup(event) {
  event.preventDefault()
  const form = event.currentTarget
  const phoneField = form.elements.namedItem('phone')
  const identityField = form.elements.namedItem('identity')
  const identity = identityField.value.trim()
  phoneField.value = phoneField.value.replace(/\D/g, '')
  if (identity.includes('@')) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identity)) {
      window.InterviaUI.notify('Enter a valid email address or choose a username.', 'warning')
      identityField.focus()
      return
    }
  } else if (!/^[A-Za-z0-9_]{3,24}$/.test(identity)) {
    window.InterviaUI.notify('Use a username with 3–24 letters, numbers, or underscores.', 'warning')
    identityField.focus()
    return
  }
  if (!form.checkValidity()) {
    const invalidField = Array.from(form.elements).find((field) => field.willValidate && !field.validity.valid)
    const message = invalidField?.name === 'phone'
      ? 'Enter a phone number using exactly 11 digits.'
      : invalidField?.validationMessage || 'Please check the highlighted fields.'
    window.InterviaUI.notify(message, 'warning')
    invalidField?.focus()
    return
  }

  return submitAuthForm(form, '/auth/register', {
    full_name: form.elements.namedItem('full_name').value.trim(),
    ...(identity.includes('@') ? { email: identity } : { username: identity }),
    password: form.elements.namedItem('password').value,
    role: form.elements.namedItem('role').value,
    phone: form.elements.namedItem('phone').value.trim(),
    municipality: form.elements.namedItem('municipality').value.trim(),
  }, 'Creating account…')
}

function inspectImage(src, name) {
  document.getElementById('inspectedImage').src = src
  document.getElementById('lightboxCaption').textContent = name
  document.getElementById('imageLightbox').style.display = 'flex'
  document.body.style.overflow = 'hidden'
}

function closeLightbox() {
  const lightbox = document.getElementById('imageLightbox')
  if (lightbox) lightbox.style.display = 'none'
  document.body.style.overflow = 'auto'
}

document.addEventListener('DOMContentLoaded', () => {
  void completeOAuthSignIn()
  document.getElementById('loginForm')?.addEventListener('submit', handleLogin)
  document.getElementById('signupForm')?.addEventListener('submit', handleSignup)
  document.querySelectorAll('[data-oauth-provider]').forEach((button) => {
    button.addEventListener('click', () => startOAuthSignIn(button))
  })
  document.querySelectorAll('[data-open-modal]').forEach((button) => {
    button.addEventListener('click', () => openModal(button.dataset.openModal))
  })
  document.querySelectorAll('[data-close-modal]').forEach((button) => {
    button.addEventListener('click', () => closeModal(button.dataset.closeModal))
  })
  document.querySelectorAll('[data-auth-switch]').forEach((link) => {
    link.addEventListener('click', (event) => {
      event.preventDefault()
      if (link.dataset.authSwitch === 'signup') openSignupFromLogin()
      else openLoginFromSignup()
    })
  })
  document.getElementById('imageLightbox')?.addEventListener('click', (event) => {
    if (event.target.id === 'imageLightbox' || event.target.id === 'lightboxClose') closeLightbox()
  })

  loadFrontProducts()
  const search = document.getElementById('productSearch')
  let searchTimer
  search?.addEventListener('input', () => {
    clearTimeout(searchTimer)
    searchTimer = setTimeout(() => loadFrontProducts(search.value.trim()), 250)
  })
  document.querySelectorAll('.modal-overlay').forEach((modal) => {
    modal.addEventListener('click', (event) => {
      if (event.target === modal) closeModal(modal.id)
    })
    if (window.lucide) window.lucide.createIcons()
  })
  const session = api.getSession()
  if (session?.token) {
    document.querySelector('.nav-auth-buttons')?.insertAdjacentHTML(
      'beforeend',
      '<a class="btn-signup" href="home.html">Go to dashboard</a>',
    )
  }
})
