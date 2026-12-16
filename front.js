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

function showLoading(message) {
  let loader = document.getElementById('authLoader')
  if (!loader) {
    document.body.insertAdjacentHTML('beforeend', `
      <div id="authLoader" role="status" aria-live="polite" style="position:fixed;inset:0;z-index:99999;display:none;flex-direction:column;align-items:center;justify-content:center;gap:16px;background:rgba(255,255,255,0.94)">
        <style>@keyframes authSpin { to { transform: rotate(360deg) } }</style>
        <div style="width:48px;height:48px;border-radius:50%;border:5px solid #dcfce7;border-top-color:#1f5c3a;animation:authSpin 0.8s linear infinite"></div>
        <p id="authLoaderText" style="margin:0;font-weight:600;color:#1f5c3a"></p>
      </div>`)
    loader = document.getElementById('authLoader')
  }
  document.getElementById('authLoaderText').textContent = message
  loader.style.display = 'flex'
}

function hideLoading() {
  const loader = document.getElementById('authLoader')
  if (loader) loader.style.display = 'none'
}

async function submitAuthForm(form, path, body, loadingText) {
  const button = form.querySelector('[type="submit"]')
  const originalText = button.textContent
  button.disabled = true
  button.textContent = loadingText
  showLoading(loadingText)
  try {
    const session = await api.post(path, body)
    if (session.requiresEmailConfirmation) {
      window.InterviaUI.notify(session.message, 'info', { duration: 0 })
      closeModal('signupModal')
      hideLoading()
      return
    }
    if (!session.token) throw new Error('Sign-in did not return an access token')
    api.setSession(session)
    window.location.href = 'home.html'
    return // keep the loader up while the dashboard loads
  } catch (error) {
    window.InterviaUI.notify(error.message, 'error')
  } finally {
    button.disabled = false
    button.textContent = originalText
  }
  hideLoading()
}

function clearOAuthSignupState() {
  sessionStorage.removeItem('interviaOAuthSignupRole')
  sessionStorage.removeItem('interviaOAuthSignupPhone')
  sessionStorage.removeItem('interviaGoogleSignupRole')
  sessionStorage.removeItem('interviaGoogleSignupPhone')
}

async function cancelOAuthSignIn() {
  api.clearSession()
  clearOAuthSignupState()
  const { error } = await window.InterviaSupabaseClient?.auth.signOut({ scope: 'local' }) || {}
  if (error) console.error('Could not clear the incomplete social sign-in session', error)
}

function showProfileForm(session) {
  const role = sessionStorage.getItem('interviaOAuthSignupRole') || 'customer'
  const phone = sessionStorage.getItem('interviaOAuthSignupPhone') || ''

  document.querySelectorAll('.modal-overlay').forEach((modal) => closeModal(modal.id))
  document.body.insertAdjacentHTML('beforeend', `
    <div id="completeProfileModal" class="modal-overlay" style="display:none">
      <div class="modal-content" style="max-width:420px;width:92%">
        <div class="modal-header">
          <h2 class="modal-title">Complete your profile</h2>
        </div>
        <form id="completeProfileForm" class="auth-form">
          <div class="input-group">
            <label for="cpRole">Account type</label>
            <select id="cpRole" name="role" required>
              <option value="customer">Customer</option>
              <option value="farmer">Farmer</option>
            </select>
          </div>
          <div class="input-group">
            <label for="cpPhone">Phone number</label>
            <input id="cpPhone" name="phone" type="tel" inputmode="numeric" pattern="[0-9]{11}" maxlength="11" placeholder="09XXXXXXXXX" required>
          </div>
          <div class="input-group">
            <label for="cpMunicipality">Municipality</label>
            <input id="cpMunicipality" name="municipality" type="text" required>
          </div>
          <button type="submit" class="btn-signup">Finish sign up</button>
          <button type="button" id="cpCancel" class="btn-signup">Cancel</button>
        </form>
      </div>
    </div>`)

  const form = document.getElementById('completeProfileForm')
  form.elements.namedItem('role').value = role
  form.elements.namedItem('phone').value = phone
  openModal('completeProfileModal')

  document.getElementById('cpCancel').addEventListener('click', async () => {
    await cancelOAuthSignIn()
    window.location.replace(window.location.pathname)
  })

  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    const button = form.querySelector('[type="submit"]')
    button.disabled = true
    showLoading('Creating your account…')
    try {
      api.setSession(session)
      const { user } = await api.post('/auth/complete-oauth-profile', {
        role: form.elements.namedItem('role').value,
        phone: form.elements.namedItem('phone').value.trim(),
        municipality: form.elements.namedItem('municipality').value.trim(),
      })
      api.setSession({ ...session, user })
      clearOAuthSignupState()
      window.location.replace('home.html')
    } catch (error) {
      api.clearSession()
      hideLoading()
      window.InterviaUI.notify(error.message, 'error')
      button.disabled = false
    }
  })
}

async function completeOAuthSignIn() {
  if (!window.InterviaAuth?.isOAuthCallback()) return

  showLoading('Signing you in…')
  try {
    const authSession = await window.InterviaAuth.getSession()
    if (!authSession) throw new Error('Google did not return an authenticated session')

    const session = {
      token: authSession.access_token,
      refreshToken: authSession.refresh_token,
      expiresAt: authSession.expires_at,
    }
    api.setSession(session)
    const { user, needsProfile } = await api.post('/auth/complete-oauth-profile', {})

    if (needsProfile) {
      // Stay signed out of the app until the form is submitted.
      api.clearSession()
      hideLoading()
      showProfileForm(session)
      return
    }

    api.setSession({ ...session, user })
    clearOAuthSignupState()
    window.location.replace('home.html')
  } catch (error) {
    await cancelOAuthSignIn()
    hideLoading()
    window.InterviaUI.notify(error.message, 'error')
  }
}

async function startOAuthSignIn(button) {
  const { oauthProvider: provider, oauthFlow: flow } = button.dataset
  if (!window.InterviaAuth) {
    window.InterviaUI.notify('Social sign-in could not be initialized. Check the Supabase frontend configuration.', 'error')
    return
  }

  clearOAuthSignupState()
  if (flow === 'signup') {
    // Used to pre-fill the "Complete your profile" form.
    const form = document.getElementById('signupForm')
    sessionStorage.setItem('interviaOAuthSignupRole', form?.elements.namedItem('role')?.value || 'customer')
    const phone = (form?.elements.namedItem('phone')?.value || '').replace(/\D/g, '')
    if (/^[0-9]{11}$/.test(phone)) sessionStorage.setItem('interviaOAuthSignupPhone', phone)
  }

  button.disabled = true
  showLoading('Connecting to Google…')
  try {
    await window.InterviaAuth.signInWithProvider(provider)
  } catch (error) {
    clearOAuthSignupState()
    hideLoading()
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

// Reset the loader if the page is restored with the browser's Back button.
window.addEventListener('pageshow', (event) => {
  if (!event.persisted) return
  hideLoading()
  document.querySelectorAll('button[disabled]').forEach((button) => { button.disabled = false })
})

document.addEventListener('DOMContentLoaded', () => {
  // Facebook login is no longer offered.
  document.querySelectorAll('[data-oauth-provider="facebook"]').forEach((button) => button.remove())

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
