const FOOD_PRICES_URL = 'https://hapi.humdata.org/api/v2/food-security-nutrition-poverty/food-prices-market-monitor'
const LOCATION_FILTERS = [
  { admin2_name: 'Butuan City' },
  { admin1_name: 'Region XIII' },
  { admin1_name: 'Caraga' },
]

function createHapiError(status, message) {
  return Object.assign(new Error(message), { status })
}

export async function fetchHapiFoodPrices({
  appIdentifier = process.env.HAPI_APP_IDENTIFIER,
  fetchImpl = globalThis.fetch,
} = {}) {
  const identifier = appIdentifier?.trim()
  if (!identifier) {
    throw createHapiError(503, 'HAPI food prices are not configured. Set HAPI_APP_IDENTIFIER on the API server.')
  }

  for (const locationFilter of LOCATION_FILTERS) {
    const url = new URL(FOOD_PRICES_URL)
    url.searchParams.set('location_code', 'PHL')
    url.searchParams.set('output_format', 'json')
    url.searchParams.set('limit', '10000')
    for (const [name, value] of Object.entries(locationFilter)) {
      url.searchParams.set(name, value)
    }

    let response
    try {
      response = await fetchImpl(url, {
        headers: { 'X-HDX-HAPI-APP-IDENTIFIER': identifier },
        signal: AbortSignal.timeout(10000),
      })
    } catch {
      throw createHapiError(502, 'Could not reach HDX HAPI for food prices. Try again later.')
    }

    if (!response.ok) {
      const message = response.status === 403 || response.status === 422
        ? 'HDX HAPI rejected its app identifier. Check HAPI_APP_IDENTIFIER on the API server.'
        : `HDX HAPI returned an error (${response.status}). Try again later.`
      throw createHapiError(502, message)
    }

    let payload
    try {
      payload = await response.json()
    } catch {
      throw createHapiError(502, 'HDX HAPI returned an invalid food-price response.')
    }
    if (!Array.isArray(payload?.data)) {
      throw createHapiError(502, 'HDX HAPI returned an invalid food-price response.')
    }
    if (payload.data.length) {
      return {
        region: locationFilter.admin2_name || locationFilter.admin1_name,
        data: payload.data,
      }
    }
  }

  return { region: 'Caraga (Region XIII)', data: [] }
}
