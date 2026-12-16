const api = window.InterviaAPI
const savedSession = api.getSession()
let currentUser = savedSession?.user
let products = []
let cartItems = []
let orders = []
let notifications = []
let currentCategory = 'All'
let currentProduct = null
let currentEditId = null
let hapiMarketPriceResult = null
let realtimeCleanup
let productImagePreviewUrl = null
const marketPriceFilterOptions = {
  marketProductFilter: [],
  marketLocationFilter: [],
}

const PRODUCT_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const MAX_PRODUCT_IMAGE_SIZE = 5 * 1024 * 1024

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

function formatPrice(value) {
  return `₱${Number(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function formatUnitPrice(product) {
  return `${formatPrice(product.price_per_unit)}/${escapeHtml(product.unit)}`
}

function productCard(product, management = false) {
  const image = escapeHtml(imageUrl(product.image_url))
  const ownProduct = product.farmer_id === currentUser.id
  const actions = management
    ? `<div class="shop-actions">
        <button class="btn-edit" type="button" data-action="edit-product" data-id="${escapeHtml(product.id)}">Edit</button>
        <button class="btn-delete" type="button" data-action="delete-product" data-id="${escapeHtml(product.id)}">Remove</button>
      </div>`
    : currentUser.role === 'customer'
      ? `<button class="btn-buy" type="button" data-action="add-product" data-id="${escapeHtml(product.id)}" ${product.stock_quantity < 1 ? 'disabled' : ''}>
          ${product.stock_quantity < 1 ? 'Out of Stock' : '<i data-lucide="shopping-basket"></i> Add to Basket'}
        </button>`
      : ''
  return `<article class="product-card">
    <div class="card-img-container" data-action="inspect-image" data-image="${image}" data-name="${escapeHtml(product.name)}" style="cursor: zoom-in;">
      <img src="${image}" alt="${escapeHtml(product.name)}" class="product-img">
      <div class="location-tag">${escapeHtml(product.farmer?.municipality || product.farmer?.full_name || '')}</div>
    </div>
    <div class="card-name">${escapeHtml(product.name)}</div>
    <div class="card-seller">By ${escapeHtml(product.farmer?.full_name || 'Local farmer')} · <span class="cat-label">${escapeHtml(product.category)}</span></div>
    <div class="card-price">${formatUnitPrice(product)}</div>
    <div class="card-seller">Available: ${Number(product.stock_quantity)} ${escapeHtml(product.unit)}${ownProduct && !management ? ' · Your listing' : ''}</div>
    ${actions}
  </article>`
}

function renderIcons() {
  if (window.lucide) window.lucide.createIcons()
}

function setSection(sectionId, navId) {
  ;['marketplaceSection', 'myshopSection', 'accountCenter', 'myOrdersSection', 'marketValuesSection'].forEach((id) => {
    const section = document.getElementById(id)
    if (section) section.style.display = id === sectionId ? 'block' : 'none'
  })
  document.querySelectorAll('.menu-item').forEach((item) => item.classList.remove('active'))
  document.getElementById(navId)?.classList.add('active')
  if (window.innerWidth < 768 && document.getElementById('sidebar')?.classList.contains('active')) toggleSidebar()
}

async function loadProducts() {
  const grid = document.getElementById('homeProductGrid')
  if (grid) grid.innerHTML = '<p>Loading marketplace…</p>'
  const params = new URLSearchParams()
  const search = document.getElementById('mainSearch')?.value.trim()
  if (search) params.set('search', search)
  if (currentCategory !== 'All') params.set('category', currentCategory)
  try {
    const result = await api.get(`/products${params.size ? `?${params}` : ''}`)
    products = result.products
    populateMarketPriceFilters()
    renderMarketplace()
    renderMyShop()
    renderMarketValues()
  } catch (error) {
    if (grid) grid.innerHTML = `<p>${escapeHtml(error.message)}</p>`
  }
}

function renderMarketplace() {
  const grid = document.getElementById('homeProductGrid')
  if (!grid) return
  grid.innerHTML = products.length
    ? products.map((product) => productCard(product)).join('')
    : '<p style="grid-column:1/-1;text-align:center;padding:40px;">No live harvests match your search.</p>'
  renderIcons()
}

function renderMyShop() {
  const grid = document.getElementById('myShopGrid')
  if (!grid || currentUser.role !== 'farmer') return
  const mine = products.filter((product) => product.farmer_id === currentUser.id)
  grid.innerHTML = mine.length
    ? mine.map((product) => productCard(product, true)).join('')
    : '<p style="grid-column:1/-1;text-align:center;padding:20px;">You have not posted any harvests yet.</p>'
  renderIcons()
}

async function showMarketplace() {
  setSection('marketplaceSection', 'nav-marketplace')
  await loadProducts()
}

async function showMyShop() {
  currentCategory = 'All'
  document.getElementById('mainSearch').value = ''
  setSection('myshopSection', 'nav-myshop')
  await Promise.all([loadProducts(), loadSellerOrders()])
}

async function showMyOrders() {
  setSection('myOrdersSection', 'nav-myorders')
  await Promise.all([loadOrders(), loadNotifications()])
}

function showAccountCenter() {
  setSection('accountCenter')
}

async function showMarketValues() {
  currentCategory = 'All'
  document.getElementById('mainSearch').value = ''
  setSection('marketValuesSection', 'nav-marketvalues')
  await Promise.all([loadProducts(), loadHapiMarketPrices()])
}

function getMarketPriceFilters() {
  return {
    product: document.getElementById('marketProductFilter').value.trim().toLowerCase(),
    location: document.getElementById('marketLocationFilter').value.trim().toLowerCase(),
  }
}

function getUniqueFilterOptions(values) {
  const options = new Map()
  for (const value of values) {
    const label = String(value || '').trim()
    if (label && !options.has(label.toLowerCase())) options.set(label.toLowerCase(), label)
  }
  return [...options.values()].sort((left, right) => left.localeCompare(right))
}

function populateMarketPriceFilters() {
  const productInput = document.getElementById('marketProductFilter')
  const locationInput = document.getElementById('marketLocationFilter')
  if (!productInput || !locationInput) return

  const hapiRecords = hapiMarketPriceResult?.data || []
  const productOptions = getUniqueFilterOptions([
    ...products.map((product) => product.name),
    ...hapiRecords.map((record) => record.commodity_name),
  ])
  const locationOptions = getUniqueFilterOptions([
    ...products.map((product) => product.farmer?.municipality),
    ...hapiRecords.flatMap((record) => [record.market_name, record.admin2_name, record.admin1_name]),
  ])

  for (const [input, options] of [[productInput, productOptions], [locationInput, locationOptions]]) {
    marketPriceFilterOptions[input.id] = options
    const selected = input.dataset.selectedValue
    if (selected && !options.includes(selected)) {
      input.value = ''
      delete input.dataset.selectedValue
      delete input.dataset.searching
    }
    if (!document.getElementById(input.getAttribute('aria-controls')).hidden) {
      renderMarketFilterOptions(input)
    }
  }
}

function getMarketFilterElements(input) {
  return {
    wrapper: input.closest('.market-combobox'),
    listbox: document.getElementById(input.getAttribute('aria-controls')),
  }
}

function setMarketFilterExpanded(input, expanded) {
  const { wrapper, listbox } = getMarketFilterElements(input)
  const toggle = wrapper.querySelector('.market-combobox-toggle')
  input.setAttribute('aria-expanded', String(expanded))
  toggle.setAttribute('aria-expanded', String(expanded))
  listbox.hidden = !expanded
  if (!expanded) {
    input.removeAttribute('aria-activedescendant')
    delete input.dataset.activeIndex
  }
}

function renderMarketFilterOptions(input) {
  const { listbox } = getMarketFilterElements(input)
  const search = input.dataset.searching === 'true' ? input.value.trim().toLowerCase() : ''
  const selected = input.dataset.selectedValue ?? (input.value ? null : '')
  const choices = [
    { value: '', label: input.placeholder },
    ...marketPriceFilterOptions[input.id].map((label) => ({ value: label, label })),
  ].filter((choice) => !search || choice.label.toLowerCase().includes(search))

  listbox.replaceChildren()
  if (!choices.length) {
    const emptyState = document.createElement('div')
    emptyState.className = 'market-filter-empty'
    emptyState.textContent = 'No matching choices'
    listbox.append(emptyState)
    delete input.dataset.activeIndex
    input.removeAttribute('aria-activedescendant')
    return
  }

  choices.forEach((choice, index) => {
    const option = document.createElement('div')
    option.id = `${input.id}Option${index}`
    option.className = 'market-filter-option'
    option.setAttribute('role', 'option')
    option.setAttribute('aria-selected', String(choice.value === selected))
    option.dataset.value = choice.value
    option.textContent = choice.label
    option.addEventListener('pointerdown', (event) => {
      event.preventDefault()
      selectMarketFilterOption(input, choice.value)
    })
    listbox.append(option)
  })

  delete input.dataset.activeIndex
  input.removeAttribute('aria-activedescendant')
}

function openMarketFilter(input) {
  renderMarketFilterOptions(input)
  setMarketFilterExpanded(input, true)
}

function closeMarketFilter(input) {
  setMarketFilterExpanded(input, false)
}

function selectMarketFilterOption(input, value) {
  input.value = value
  delete input.dataset.searching
  if (value) input.dataset.selectedValue = value
  else delete input.dataset.selectedValue
  closeMarketFilter(input)
  renderFilteredMarketPrices()
}

function setActiveMarketFilterOption(input, index) {
  const { listbox } = getMarketFilterElements(input)
  const options = [...listbox.querySelectorAll('[role="option"]')]
  if (!options.length) return
  const activeIndex = (index + options.length) % options.length
  options.forEach((option, optionIndex) => option.classList.toggle('is-active', optionIndex === activeIndex))
  input.dataset.activeIndex = String(activeIndex)
  input.setAttribute('aria-activedescendant', options[activeIndex].id)
  options[activeIndex].scrollIntoView({ block: 'nearest' })
}

function initializeMarketPriceFilters() {
  for (const input of document.querySelectorAll('#marketProductFilter, #marketLocationFilter')) {
    const { wrapper, listbox } = getMarketFilterElements(input)
    const toggle = wrapper.querySelector('.market-combobox-toggle')

    input.addEventListener('focus', () => {
      if (input.dataset.selectedValue) input.select()
      openMarketFilter(input)
    })
    input.addEventListener('input', () => {
      delete input.dataset.selectedValue
      input.dataset.searching = 'true'
      openMarketFilter(input)
      renderFilteredMarketPrices()
    })
    input.addEventListener('keydown', (event) => {
      const activeIndex = Number(input.dataset.activeIndex ?? -1)
      const optionCount = listbox.querySelectorAll('[role="option"]').length
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        if (listbox.hidden) openMarketFilter(input)
        const nextIndex = event.key === 'ArrowDown'
          ? (input.dataset.activeIndex === undefined ? 0 : activeIndex + 1)
          : (input.dataset.activeIndex === undefined ? optionCount - 1 : activeIndex - 1)
        setActiveMarketFilterOption(input, nextIndex)
      } else if (event.key === 'Enter' && !listbox.hidden) {
        const activeId = input.getAttribute('aria-activedescendant')
        const activeOption = activeId ? document.getElementById(activeId) : null
        if (activeOption) {
          event.preventDefault()
          selectMarketFilterOption(input, activeOption.dataset.value)
        }
      } else if (event.key === 'Escape' && !listbox.hidden) {
        event.preventDefault()
        closeMarketFilter(input)
      }
    })
    toggle.addEventListener('click', () => {
      const wasExpanded = !listbox.hidden
      input.focus()
      if (wasExpanded) closeMarketFilter(input)
      else openMarketFilter(input)
    })
    wrapper.addEventListener('focusout', () => {
      setTimeout(() => {
        if (!wrapper.contains(document.activeElement)) closeMarketFilter(input)
      }, 0)
    })
  }

  document.addEventListener('pointerdown', (event) => {
    for (const input of document.querySelectorAll('#marketProductFilter, #marketLocationFilter')) {
      if (!input.closest('.market-combobox').contains(event.target)) closeMarketFilter(input)
    }
  })
}

function matchesMarketPriceFilters(productText, locationText, filters) {
  return (!filters.product || productText.toLowerCase().includes(filters.product))
    && (!filters.location || locationText.toLowerCase().includes(filters.location))
}

function renderFilteredMarketPrices() {
  renderMarketValues()
  if (hapiMarketPriceResult) renderHapiFoodPrices(hapiMarketPriceResult)
}

function clearMarketPriceFilters() {
  for (const input of document.querySelectorAll('#marketProductFilter, #marketLocationFilter')) {
    input.value = ''
    delete input.dataset.selectedValue
    delete input.dataset.searching
    closeMarketFilter(input)
  }
  renderFilteredMarketPrices()
}

function renderMarketValues() {
  const grid = document.getElementById('marketValuesGrid')
  if (!grid) return
  const filters = getMarketPriceFilters()
  const matchingProducts = products.filter((product) => matchesMarketPriceFilters(
    `${product.name} ${product.category}`,
    `${product.farmer?.municipality || ''} ${product.farmer?.full_name || ''}`,
    filters,
  ))
  grid.innerHTML = matchingProducts.length
    ? matchingProducts.map((product) => `<article class="product-card">
        <div class="card-name">${escapeHtml(product.name)}</div>
        <div class="card-seller">${escapeHtml(product.category)} · ${escapeHtml(product.farmer?.municipality || '')}</div>
        <div class="card-price">${formatUnitPrice(product)}</div>
      </article>`).join('')
    : products.length
      ? '<p>No farmer listings match these filters.</p>'
      : '<p>No live prices are available.</p>'
}

function formatHapiPrice(record) {
  const price = Number(record.price)
  if (!Number.isFinite(price)) return 'Price unavailable'
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: record.currency_code,
      maximumFractionDigits: 2,
    }).format(price)
  } catch {
    return `${record.currency_code || ''} ${price.toLocaleString(undefined, { maximumFractionDigits: 2 })}`.trim()
  }
}

function renderHapiFoodPrices(result) {
  const grid = document.getElementById('hapiFoodPricesGrid')
  const scope = document.getElementById('hapiMarketPricesScope')
  if (!grid || !scope) return

  const latestPrices = new Map()
  for (const record of result.data) {
    const key = [
      record.market_code,
      record.commodity_code,
      record.price_type,
      record.currency_code,
      record.unit,
    ].join(':')
    const existing = latestPrices.get(key)
    const date = Date.parse(record.reference_period_start) || 0
    const existingDate = existing ? Date.parse(existing.reference_period_start) || 0 : -1
    if (!existing || date > existingDate) latestPrices.set(key, record)
  }

  const filters = getMarketPriceFilters()
  const matchingPrices = [...latestPrices.values()].filter((record) => matchesMarketPriceFilters(
    `${record.commodity_name || ''} ${record.commodity_category || ''}`,
    `${record.market_name || ''} ${record.admin2_name || ''} ${record.admin1_name || ''}`,
    filters,
  ))
  const records = matchingPrices
    .sort((left, right) => (Date.parse(right.reference_period_start) || 0) - (Date.parse(left.reference_period_start) || 0))
    .slice(0, 100)
  const hasFilters = filters.product || filters.location
  scope.textContent = `Coverage: ${result.region}. Showing ${records.length}${matchingPrices.length > records.length ? ` of ${matchingPrices.length}` : ''} latest market observations${hasFilters ? ' matching filters' : ''}.`

  grid.innerHTML = records.length
    ? records.map((record) => {
      const location = record.market_name || record.admin2_name || record.admin1_name || result.region
      const date = new Date(record.reference_period_start)
      const dateLabel = Number.isNaN(date.valueOf()) ? '' : date.toLocaleDateString()
      const details = [record.price_type, record.unit, dateLabel && `Reported ${dateLabel}`]
        .filter(Boolean)
        .map(escapeHtml)
        .join(' · ')
      return `<article class="product-card hapi-price-card">
        <div class="card-name">${escapeHtml(record.commodity_name || 'Food commodity')}</div>
        <div class="card-seller">${escapeHtml(location)} · ${escapeHtml(record.commodity_category || '')}</div>
        <div class="card-price">${escapeHtml(formatHapiPrice(record))}</div>
        <div class="market-price-details">${details}</div>
      </article>`
    }).join('')
    : result.data.length
      ? '<p>No HDX HAPI observations match these filters.</p>'
      : '<p>No regional food-price observations were returned by HDX HAPI.</p>'
}

async function loadHapiMarketPrices() {
  const grid = document.getElementById('hapiFoodPricesGrid')
  if (!grid) return
  grid.innerHTML = '<p>Loading HDX HAPI food prices…</p>'
  try {
    hapiMarketPriceResult = await api.get('/market-prices')
    populateMarketPriceFilters()
    renderHapiFoodPrices(hapiMarketPriceResult)
  } catch (error) {
    hapiMarketPriceResult = null
    grid.innerHTML = `<p>${escapeHtml(error.message)}</p>`
  }
}

function openPostModal(product = null) {
  if (currentUser.role !== 'farmer') return window.InterviaUI.notify('Only farmer accounts can post harvests.', 'warning')
  const form = document.getElementById('postHarvestForm')
  form.reset()
  currentEditId = product?.id ?? null
  document.getElementById('post-modal-title').textContent = product ? 'Edit Harvest' : 'Post New Harvest'
  document.getElementById('post-submit-btn').textContent = product ? 'Save Changes' : 'List Harvest'
  form.elements.namedItem('image_url').value = product?.image_url || ''
  if (product) {
    form.elements.namedItem('name').value = product.name
    form.elements.namedItem('category').value = product.category
    form.elements.namedItem('price_per_unit').value = product.price_per_unit
    form.elements.namedItem('unit').value = product.unit
    form.elements.namedItem('stock_quantity').value = product.stock_quantity
  }
  document.getElementById('postModal').style.display = 'flex'
  document.body.style.overflow = 'hidden'
  updateProductPreview()
  renderIcons()
}

function closePostModal() {
  document.getElementById('postModal').style.display = 'none'
  document.body.style.overflow = 'auto'
  currentEditId = null
  if (productImagePreviewUrl) URL.revokeObjectURL(productImagePreviewUrl)
  productImagePreviewUrl = null
}

async function handlePostHarvest(event) {
  event.preventDefault()
  const form = event.currentTarget
  const button = document.getElementById('post-submit-btn')
  const original = button.textContent
  const body = {
    name: form.elements.namedItem('name').value.trim(),
    category: form.elements.namedItem('category').value,
    price_per_unit: Number(form.elements.namedItem('price_per_unit').value),
    unit: form.elements.namedItem('unit').value,
    stock_quantity: Number(form.elements.namedItem('stock_quantity').value),
    image_url: form.elements.namedItem('image_url').value,
  }
  const imageFile = form.elements.namedItem('image_file').files[0]
  let uploadedImage = null
  let listingSaved = false
  button.disabled = true
  button.textContent = currentEditId ? 'Saving…' : 'Listing…'
  try {
    if (imageFile) {
      uploadedImage = await api.upload('/products/images', imageFile)
      body.image_url = uploadedImage.imageUrl
    }

    const result = currentEditId
      ? await api.put(`/products/${currentEditId}`, body)
      : await api.post('/products', body)
    listingSaved = true
    if (result.warning) window.InterviaUI.notify(result.warning, 'warning')
    closePostModal()
    await loadProducts()
  } catch (error) {
    if (uploadedImage?.path && !listingSaved) {
      try {
        await api.delete('/products/images', { path: uploadedImage.path })
      } catch (cleanupError) {
        console.error('Could not clean up an image after the listing failed to save', cleanupError)
        window.InterviaUI.notify(`${error.message} The uploaded image could not be removed from storage.`, 'error')
        return
      }
    }
    window.InterviaUI.notify(error.message, 'error')
  } finally {
    button.disabled = false
    button.textContent = original
  }
}

async function editProduct(id) {
  const product = products.find((entry) => entry.id === id)
  if (product) openPostModal(product)
}

async function deleteProduct(id) {
  const confirmed = await window.InterviaUI.confirm('Remove this harvest listing?', {
    title: 'Remove harvest listing?',
    confirmLabel: 'Remove listing',
    danger: true,
  })
  if (!confirmed) return
  try {
    const result = await api.delete(`/products/${id}`)
    if (result.warning) window.InterviaUI.notify(result.warning, 'warning')
    await loadProducts()
  } catch (error) {
    window.InterviaUI.notify(error.message, 'error')
  }
}

async function loadCart() {
  if (currentUser.role !== 'customer') return
  try {
    const result = await api.get(`/cart/${encodeURIComponent(currentUser.id)}`)
    cartItems = result.items
    updateCartUI()
  } catch (error) {
    window.InterviaUI.notify(error.message, 'error')
  }
}

function openQtyModal(product) {
  if (currentUser.role !== 'customer') return window.InterviaUI.notify('Use a customer account to add products to a cart.', 'warning')
  currentProduct = products.find((entry) => entry.id === product.id) || product
  document.getElementById('qty-prod-name').textContent = currentProduct.name
  document.getElementById('qty-prod-price').textContent = formatUnitPrice(currentProduct)
  document.getElementById('qty-prod-img').src = imageUrl(currentProduct.image_url)
  const input = document.getElementById('qty-input')
  input.value = 1
  input.max = currentProduct.stock_quantity
  updateSelectedQuantityTotal()
  document.getElementById('qtyModal').style.display = 'flex'
  renderIcons()
}

function closeQtyModal() {
  document.getElementById('qtyModal').style.display = 'none'
}

function adjustQty(amount) {
  const input = document.getElementById('qty-input')
  const maximum = Number(input.max) || Number.MAX_SAFE_INTEGER
  input.value = Math.max(1, Math.min(maximum, Number(input.value) + amount))
  updateSelectedQuantityTotal()
}

function updateSelectedQuantityTotal() {
  if (!currentProduct) return
  const quantity = Number(document.getElementById('qty-input').value) || 1
  document.getElementById('qty-selected-total').textContent = formatPrice(
    Number(currentProduct.price_per_unit) * quantity,
  )
}

async function confirmAdd() {
  if (!currentProduct) return
  const button = document.getElementById('confirmAddBtn')
  button.disabled = true
  try {
    await api.post('/cart', {
      user_id: currentUser.id,
      product_id: currentProduct.id,
      quantity: Number(document.getElementById('qty-input').value),
    })
    closeQtyModal()
    currentProduct = null
    await loadCart()
  } catch (error) {
    window.InterviaUI.notify(error.message, 'error')
  } finally {
    button.disabled = false
  }
}

function toggleCart() {
  if (currentUser.role !== 'customer') return
  document.getElementById('cartDrawer')?.classList.toggle('active')
}

function updateCartUI() {
  const container = document.getElementById('cartItemsList')
  if (!container) return
  const totalQuantity = cartItems.reduce((sum, item) => sum + Number(item.quantity), 0)
  const itemLabel = totalQuantity === 1 ? 'ITEM' : 'ITEMS'
  document.getElementById('cartCountLabel').textContent = `${totalQuantity} ${itemLabel}`
  document.getElementById('cart-badge').textContent = totalQuantity
  container.innerHTML = cartItems.length
    ? cartItems.map((item) => {
      const product = item.product
      const quantity = Number(item.quantity)
      const lineTotal = Number(product.price_per_unit) * quantity
      return `<div class="cart-item">
        <img src="${escapeHtml(imageUrl(product.image_url))}" alt="${escapeHtml(product.name)}">
        <div class="cart-item-info">
          <div class="cart-item-name">${escapeHtml(product.name)}</div>
          <div class="cart-item-meta">${formatUnitPrice(product)}</div>
          <div class="cart-item-qty-price">
            <button type="button" class="qty-btn" data-action="cart-quantity" data-id="${escapeHtml(item.id)}" data-quantity="${quantity - 1}" aria-label="Decrease quantity">−</button>
            <span>Qty: ${quantity}</span>
            <button type="button" class="qty-btn" data-action="cart-quantity" data-id="${escapeHtml(item.id)}" data-quantity="${quantity + 1}" aria-label="Increase quantity">+</button>
          </div>
        </div>
        <div class="cart-item-actions">
          <strong class="cart-item-line-total">${formatPrice(lineTotal)}</strong>
          <button class="btn-remove-item" type="button" data-action="remove-cart-item" data-id="${escapeHtml(item.id)}" aria-label="Remove ${escapeHtml(product.name)}">
            <i data-lucide="trash-2"></i>
          </button>
        </div>
      </div>`
    }).join('')
    : '<div class="empty-cart-msg" style="text-align:center;padding:40px 20px;"><p style="color:#666;">Your basket is empty</p></div>'

  const subtotal = cartItems.reduce(
    (sum, item) => sum + Number(item.product.price_per_unit) * Number(item.quantity),
    0,
  )
  document.getElementById('cartSubtotal').textContent = formatPrice(subtotal)
  document.getElementById('cartTotalAmount').textContent = formatPrice(subtotal)
  renderIcons()
}

async function setCartQuantity(itemId, quantity) {
  try {
    if (quantity < 1) await api.delete(`/cart/${itemId}`)
    else await api.put(`/cart/${itemId}`, { quantity })
    await loadCart()
  } catch (error) {
    window.InterviaUI.notify(error.message, 'error')
  }
}

async function removeFromCart(itemId) {
  await setCartQuantity(itemId, 0)
}

function setDeliveryDetailsVisible(visible) {
  const section = document.getElementById('deliveryDetails')
  const toggle = document.getElementById('deliveryDetailsToggle')
  section.hidden = !visible
  toggle.setAttribute('aria-expanded', String(visible))
  toggle.querySelector('span').textContent = visible ? 'Hide delivery details' : 'Show delivery details'
}

function toggleDeliveryDetails() {
  const toggle = document.getElementById('deliveryDetailsToggle')
  setDeliveryDetailsVisible(toggle.getAttribute('aria-expanded') !== 'true')
}

async function processCheckout() {
  if (!cartItems.length) return window.InterviaUI.notify('Your basket is empty.', 'warning')
  const address = document.getElementById('deliveryInfo').value.trim()
  const contact = document.getElementById('deliveryContact').value.trim()
  if (!address || !contact) {
    setDeliveryDetailsVisible(true)
    if (!address) {
      document.getElementById('deliveryInfo').focus()
      return window.InterviaUI.notify('Enter a delivery address before placing your order.', 'warning')
    }
    document.getElementById('deliveryContact').focus()
    return window.InterviaUI.notify('Enter a delivery contact number before placing your order.', 'warning')
  }
  const button = document.querySelector('.btn-checkout-modern')
  button.disabled = true
  try {
    const result = await api.post('/orders', {
      items: cartItems.map((item) => ({ productId: item.product_id, quantity: item.quantity })),
      delivery: { address, contact },
    })
    window.InterviaUI.notify(`Order ${result.orderId} placed successfully. Total: ${formatPrice(result.totalAmount)}`, 'success')
    document.getElementById('deliveryInfo').value = ''
    document.getElementById('deliveryContact').value = currentUser.phone || ''
    setDeliveryDetailsVisible(false)
    await Promise.all([loadCart(), loadOrders(), loadNotifications()])
  } catch (error) {
    window.InterviaUI.notify(error.message, 'error')
  } finally {
    button.disabled = false
  }
}

async function loadOrders() {
  if (currentUser.role !== 'customer') return
  const grid = document.getElementById('myOrdersGrid')
  if (grid) grid.innerHTML = '<p>Loading your orders…</p>'
  try {
    const result = await api.get(`/orders/customer/${encodeURIComponent(currentUser.id)}`)
    orders = result.orders
    renderOrders()
  } catch (error) {
    if (grid) grid.innerHTML = `<p>${escapeHtml(error.message)}</p>`
  }
}

function renderOrders() {
  const grid = document.getElementById('myOrdersGrid')
  if (!grid) return
  grid.innerHTML = orders.length
    ? orders.map((order) => `<article class="product-card">
        <div class="card-img-container">
          <img src="${escapeHtml(imageUrl(order.product?.image_url))}" alt="${escapeHtml(order.product_name)}" class="product-img">
          <div class="status-tag">${escapeHtml(order.status)}</div>
        </div>
        <div class="card-name">${escapeHtml(order.product_name)}</div>
        <div class="card-seller">Order ${escapeHtml(order.checkout_id || order.id)} · ${new Date(order.created_at).toLocaleString()}</div>
        <div class="card-seller">Quantity: ${Number(order.quantity_ordered)} · ${formatPrice(order.product_price)} each</div>
        <div class="card-price">${formatPrice(order.total_amount)}</div>
      </article>`).join('')
    : '<p style="grid-column:1/-1;text-align:center;padding:40px;">You have not placed any orders yet.</p>'
}

async function loadSellerOrders() {
  if (currentUser.role !== 'farmer') return
  const grid = document.getElementById('sellerOrdersGrid')
  if (!grid) return
  grid.innerHTML = '<p>Loading orders for your listings…</p>'
  try {
    const result = await api.get(`/orders/farmer/${encodeURIComponent(currentUser.id)}`)
    grid.innerHTML = result.orders.length
      ? result.orders.map((order) => {
        const next = {
          Pending: ['Confirmed', 'Confirm Order'],
          Confirmed: ['Out for Delivery', 'Mark Out for Delivery'],
          'Out for Delivery': ['Delivered', 'Mark Delivered'],
        }[order.status]
        return `<article class="product-card">
          <div class="card-name">${escapeHtml(order.product_name)}</div>
          <div class="card-seller">Customer: ${escapeHtml(order.customer?.full_name || '')} · ${escapeHtml(order.customer?.phone || '')}</div>
          <div class="card-seller">Qty: ${Number(order.quantity_ordered)} · ${escapeHtml(order.status)}</div>
          <div class="card-seller">${escapeHtml(order.delivery_info?.address || '')}</div>
          <div class="card-price">${formatPrice(order.total_amount)}</div>
          ${next ? `<button class="btn-buy" type="button" data-action="update-order" data-id="${escapeHtml(order.id)}" data-status="${escapeHtml(next[0])}">${escapeHtml(next[1])}</button>` : ''}
        </article>`
      }).join('')
      : '<p style="grid-column:1/-1;text-align:center;padding:20px;">No orders have been placed for your listings.</p>'
  } catch (error) {
    grid.innerHTML = `<p>${escapeHtml(error.message)}</p>`
  }
}

async function updateOrderStatus(orderId, status) {
  try {
    await api.patch(`/orders/${orderId}/status`, { status })
    await loadSellerOrders()
  } catch (error) {
    window.InterviaUI.notify(error.message, 'error')
  }
}

async function loadNotifications() {
  try {
    const result = await api.get(`/notifications/${encodeURIComponent(currentUser.id)}`)
    notifications = result.notifications
    renderNotifications()
  } catch (error) {
    const list = document.getElementById('orderNotifications')
    if (list) list.textContent = error.message
  }
}

function renderNotifications() {
  const list = document.getElementById('orderNotifications')
  if (!list) return
  list.innerHTML = notifications.length
    ? `<h2>Recent status updates</h2>${notifications.map((notice) => `<p class="notification-item">
      ${escapeHtml(notice.message)} · ${new Date(notice.created_at).toLocaleString()}
    </p>`).join('')}`
    : ''
  const messenger = document.getElementById('messengerList')
  if (messenger) {
    messenger.innerHTML = notifications.length
      ? notifications.slice(0, 8).map((notice) => `<div class="m-chat-item">
          <div class="m-info"><div class="m-name">${escapeHtml(notice.status)}</div><div class="m-msg">${escapeHtml(notice.message)}</div></div>
        </div>`).join('')
      : '<p style="padding:16px;">No order updates yet.</p>'
  }
}

function toggleSidebar() {
  const sidebar = document.getElementById('sidebar')
  const overlay = document.getElementById('sidebarOverlay')
  sidebar.classList.toggle('active')
  overlay.classList.toggle('active')
  document.body.style.overflow = sidebar.classList.contains('active') ? 'hidden' : 'auto'
}

async function handleLogout(event) {
  event?.preventDefault()
  try {
    if (realtimeCleanup) {
      await realtimeCleanup()
      realtimeCleanup = null
    } else if (window.InterviaRealtime) {
      await window.InterviaRealtime.clearSession()
    }
    api.clearSession()
    window.location.href = 'index.html'
  } catch (error) {
    console.error('Could not sign out of Supabase:', error)
    window.InterviaUI.notify('Could not complete sign out. Please try again.', 'error')
  }
}

function toggleMessagePopup(event) {
  event?.stopPropagation()
  const popup = document.getElementById('messageDropdown')
  if (!popup) return
  popup.classList.toggle('show')
  if (popup.classList.contains('show')) loadNotifications()
}

function inspectImage(src, name) {
  document.getElementById('inspectedImage').src = src
  document.getElementById('lightboxCaption').textContent = name
  document.getElementById('imageLightbox').style.display = 'flex'
  document.body.style.overflow = 'hidden'
}

function closeLightbox(event) {
  if (event && event.target !== event.currentTarget && event.target.id !== 'lightboxClose') return
  document.getElementById('imageLightbox').style.display = 'none'
  document.body.style.overflow = 'auto'
}

function filterCategory(category, element) {
  currentCategory = category
  document.querySelectorAll('.filter-chip').forEach((chip) => chip.classList.remove('active'))
  element?.classList.add('active')
  loadProducts()
}

function updateProductPreview() {
  const form = document.getElementById('postHarvestForm')
  const file = form.elements.namedItem('image_file').files[0]
  const path = form.elements.namedItem('image_url').value
  const preview = document.getElementById('post-img-preview')
  if (productImagePreviewUrl) URL.revokeObjectURL(productImagePreviewUrl)
  productImagePreviewUrl = null

  if (file) {
    productImagePreviewUrl = URL.createObjectURL(file)
    preview.src = productImagePreviewUrl
  } else if (path) {
    preview.src = imageUrl(path)
  } else {
    preview.removeAttribute('src')
  }

  const hasImage = Boolean(file || path)
  preview.style.display = hasImage ? 'block' : 'none'
  document.getElementById('post-image-prompt').textContent = file
    ? file.name
    : path ? 'Current image selected' : 'Choose a product image'
  document.getElementById('clear-post-image').style.display = hasImage ? 'inline-flex' : 'none'
}

function handleProductImageSelection(event) {
  const input = event.currentTarget
  const file = input.files[0]
  if (file && !PRODUCT_IMAGE_TYPES.has(file.type)) {
    input.value = ''
    window.InterviaUI.notify('Choose a JPEG, PNG, or WebP image.', 'warning')
  } else if (file && file.size > MAX_PRODUCT_IMAGE_SIZE) {
    input.value = ''
    window.InterviaUI.notify('Product images must be 5 MB or smaller.', 'warning')
  }
  updateProductPreview()
}

function clearProductImage() {
  const form = document.getElementById('postHarvestForm')
  form.elements.namedItem('image_file').value = ''
  form.elements.namedItem('image_url').value = ''
  updateProductPreview()
}

function handleProfileUpdate(event) {
  event.preventDefault()
  const form = event.currentTarget
  const button = form.querySelector('.btn-save')
  const body = {
    full_name: form.elements.namedItem('full_name').value.trim(),
    phone: form.elements.namedItem('phone').value.trim(),
    municipality: form.elements.namedItem('municipality').value.trim(),
  }
  if (!currentUser.username) body.email = form.elements.namedItem('email').value.trim()
  button.disabled = true
  api.put(`/users/${encodeURIComponent(currentUser.id)}`, body)
    .then((result) => {
      currentUser = result.user
      api.setSession({ ...api.getSession(), user: result.user })
      document.querySelectorAll('.nav-username').forEach((node) => { node.textContent = result.user.full_name })
      document.getElementById('profileName').textContent = result.user.full_name
      document.getElementById('welcomeName').textContent = result.user.full_name.split(' ')[0]
      document.getElementById('profileFullName').value = result.user.full_name
      updateProfileIdentity(result.user)
      document.getElementById('profilePhone').value = result.user.phone || ''
      document.getElementById('profileMunicipality').value = result.user.municipality || ''
      document.getElementById('deliveryContact').value = result.user.phone || ''
      window.InterviaUI.notify(result.emailChangePending
        ? 'Profile updated. Confirm the email change using the message sent to your new address.'
        : 'Profile updated.', 'success')
    })
    .catch((error) => window.InterviaUI.notify(error.message, 'error'))
    .finally(() => { button.disabled = false })
}

function updateProfilePhoto(url) {
  const imageUrl = url || 'images/farmer.jpg'
  document.getElementById('userProfileImage').src = imageUrl
  document.getElementById('sidebarAvatar').src = imageUrl
}

function updateProfileIdentity(user) {
  const identityField = document.getElementById('profileEmail')
  const identityLabel = document.getElementById('profileIdentityLabel')
  const hasUsername = Boolean(user.username)
  identityLabel.textContent = hasUsername ? 'Username' : 'Email Address'
  identityField.value = hasUsername ? user.username : user.email || ''
  identityField.readOnly = hasUsername
  identityField.required = !hasUsername
}

async function handleProfilePhotoSelection(event) {
  const input = event.currentTarget
  const file = input.files[0]
  if (!file) return
  if (!PRODUCT_IMAGE_TYPES.has(file.type)) {
    input.value = ''
    window.InterviaUI.notify('Choose a JPEG, PNG, or WebP profile photo.', 'warning')
    return
  }
  if (file.size > MAX_PRODUCT_IMAGE_SIZE) {
    input.value = ''
    window.InterviaUI.notify('Profile photos must be 5 MB or smaller.', 'warning')
    return
  }

  const button = document.querySelector('[data-action="change-profile-photo"]')
  const previewUrl = URL.createObjectURL(file)
  button.disabled = true
  updateProfilePhoto(previewUrl)
  try {
    const result = await api.upload(`/users/${encodeURIComponent(currentUser.id)}/avatar`, file)
    currentUser = result.user
    api.setSession({ ...api.getSession(), user: result.user })
    updateProfilePhoto(result.user.avatar_url)
    if (result.warning) window.InterviaUI.notify(result.warning, 'warning')
    window.InterviaUI.notify('Profile photo updated.', 'success')
  } catch (error) {
    updateProfilePhoto(currentUser.avatar_url)
    window.InterviaUI.notify(error.message, 'error')
  } finally {
    URL.revokeObjectURL(previewUrl)
    input.value = ''
    button.disabled = false
  }
}

document.addEventListener('click', (event) => {
  const view = event.target.closest('[data-view]')
  if (view) {
    event.preventDefault()
    if (view.dataset.view === 'marketplace') showMarketplace()
    if (view.dataset.view === 'orders') showMyOrders()
    if (view.dataset.view === 'shop') showMyShop()
    if (view.dataset.view === 'market-values') showMarketValues()
    return
  }

  const category = event.target.closest('[data-category]')
  if (category) {
    filterCategory(category.dataset.category, category)
    return
  }

  const target = event.target.closest('[data-action]')
  if (!target) return
  const { action, id } = target.dataset
  if (action === 'toggle-sidebar') toggleSidebar()
  if (action === 'toggle-cart') toggleCart()
  if (action === 'toggle-delivery-details') toggleDeliveryDetails()
  if (action === 'clear-market-filters') clearMarketPriceFilters()
  if (action === 'toggle-messages') toggleMessagePopup(event)
  if (action === 'account-center') showAccountCenter()
  if (action === 'change-profile-photo') document.getElementById('profilePhotoInput').click()
  if (action === 'logout') handleLogout(event)
  if (action === 'open-post-modal') openPostModal()
  if (action === 'close-post-modal') closePostModal()
  if (action === 'close-qty-modal') closeQtyModal()
  if (action === 'checkout') processCheckout()
  if (action === 'adjust-qty') adjustQty(Number(target.dataset.amount))
  if (action === 'inspect-image') inspectImage(target.dataset.image, target.dataset.name)
  if (action === 'add-product') {
    const product = products.find((entry) => entry.id === id)
    if (product) openQtyModal(product)
  }
  if (action === 'edit-product') editProduct(id)
  if (action === 'delete-product') deleteProduct(id)
  if (action === 'cart-quantity') setCartQuantity(id, Number(target.dataset.quantity))
  if (action === 'remove-cart-item') removeFromCart(id)
  if (action === 'update-order') updateOrderStatus(id, target.dataset.status)
})

document.addEventListener('DOMContentLoaded', async () => {
  if (!savedSession?.token || !currentUser?.id || !['farmer', 'customer'].includes(currentUser.role)) {
    api.clearSession()
    window.location.replace('index.html')
    return
  }

  document.querySelectorAll('.nav-username').forEach((node) => { node.textContent = currentUser.full_name })
  document.getElementById('welcomeName').textContent = currentUser.full_name.split(' ')[0]
  document.getElementById('profileName').textContent = currentUser.full_name
  document.getElementById('profileFullName').value = currentUser.full_name
  updateProfileIdentity(currentUser)
  document.getElementById('profilePhone').value = currentUser.phone || ''
  document.getElementById('profileMunicipality').value = currentUser.municipality || ''
  updateProfilePhoto(currentUser.avatar_url)
  document.getElementById('deliveryContact').value = currentUser.phone || ''
  document.getElementById('profileRole').textContent = currentUser.role === 'farmer' ? 'Farmer account' : 'Customer account'
  document.querySelector('.nav-status').textContent = currentUser.role === 'farmer' ? 'Farmer account' : 'Customer account'
  document.querySelector('.menu-label')?.classList.add('seller-only')
  if (currentUser.role !== 'farmer') {
    document.querySelectorAll('.seller-only').forEach((element) => { element.style.display = 'none' })
    document.getElementById('nav-myorders').style.display = 'flex'
    document.querySelector('.cart-btn').style.display = 'inline-flex'
  } else {
    document.getElementById('nav-myorders').style.display = 'none'
    document.querySelector('.cart-btn').style.display = 'none'
  }

  document.getElementById('postHarvestForm').addEventListener('submit', handlePostHarvest)
  document.querySelector('.settings-form').addEventListener('submit', handleProfileUpdate)
  document.getElementById('profilePhotoInput').addEventListener('change', handleProfilePhotoSelection)
  document.getElementById('confirmAddBtn').addEventListener('click', confirmAdd)
  document.getElementById('post-image').addEventListener('change', handleProductImageSelection)
  document.getElementById('clear-post-image').addEventListener('click', clearProductImage)
  document.getElementById('imageLightbox').addEventListener('click', (event) => {
    if (event.target.id === 'imageLightbox' || event.target.id === 'lightboxClose') closeLightbox()
  })
  document.getElementById('mainSearch').addEventListener('input', () => {
    clearTimeout(window.interviaSearchTimer)
    window.interviaSearchTimer = setTimeout(loadProducts, 250)
  })
  initializeMarketPriceFilters()
  document.querySelectorAll('.modal-overlay').forEach((modal) => {
    modal.addEventListener('click', (event) => {
      if (event.target === modal) {
        if (modal.id === 'postModal') closePostModal()
        else {
          modal.style.display = 'none'
          document.body.style.overflow = 'auto'
        }
      }
    })
  })
  document.addEventListener('click', (event) => {
    const popup = document.getElementById('messageDropdown')
    if (popup && !popup.contains(event.target) && !event.target.closest('.message-dropdown-container')) {
      popup.classList.remove('show')
    }
  })

  renderIcons()
  await Promise.all([loadProducts(), loadCart()])
  await Promise.all([
    currentUser.role === 'customer' ? loadOrders() : Promise.resolve(),
    loadNotifications(),
  ])
  if (window.InterviaRealtime) {
    try {
      await window.InterviaRealtime.initializeSession(savedSession, currentUser.id)
      if (currentUser.role === 'customer') {
        realtimeCleanup = await window.InterviaRealtime.watchCustomerOrders(
          savedSession,
          currentUser.id,
          async () => {
            await Promise.all([loadOrders(), loadNotifications()])
          },
        )
      }
    } catch (error) {
      console.error('Could not initialize Supabase Auth and Realtime:', error)
    }
  }
})
