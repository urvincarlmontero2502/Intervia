import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fetchHapiFoodPrices } from '../lib/hapiFoodPrices.js'

function response(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => ({ data }),
  }
}

test('food prices requests Butuan City first and sends the configured identifier in a header', async () => {
  const rows = [{ commodity_name: 'Rice' }]
  let requestUrl
  let requestOptions

  const result = await fetchHapiFoodPrices({
    appIdentifier: 'encoded-app-id',
    fetchImpl: async (url, options) => {
      requestUrl = new URL(url)
      requestOptions = options
      return response(rows)
    },
  })

  assert.equal(requestUrl.searchParams.get('location_code'), 'PHL')
  assert.equal(requestUrl.searchParams.get('admin2_name'), 'Butuan City')
  assert.equal(requestOptions.headers['X-HDX-HAPI-APP-IDENTIFIER'], 'encoded-app-id')
  assert.deepEqual(result, { region: 'Butuan City', data: rows })
})

test('food prices fall back to Region XIII when the Butuan City filter is empty', async () => {
  const rows = [{ commodity_name: 'Rice' }]
  const requestedLocations = []

  const result = await fetchHapiFoodPrices({
    appIdentifier: 'encoded-app-id',
    fetchImpl: async (url) => {
      const parsedUrl = new URL(url)
      requestedLocations.push([
        parsedUrl.searchParams.get('admin2_name'),
        parsedUrl.searchParams.get('admin1_name'),
      ])
      return response(parsedUrl.searchParams.has('admin2_name') ? [] : rows)
    },
  })

  assert.deepEqual(requestedLocations, [
    ['Butuan City', null],
    [null, 'Region XIII'],
  ])
  assert.deepEqual(result, { region: 'Region XIII', data: rows })
})

test('food prices fall back to Caraga when Region XIII also has no data', async () => {
  const requestedRegions = []

  const result = await fetchHapiFoodPrices({
    appIdentifier: 'encoded-app-id',
    fetchImpl: async (url) => {
      requestedRegions.push(new URL(url).searchParams.get('admin1_name'))
      return response([])
    },
  })

  assert.deepEqual(requestedRegions, [null, 'Region XIII', 'Caraga'])
  assert.deepEqual(result, { region: 'Caraga (Region XIII)', data: [] })
})

test('food prices report missing HAPI configuration explicitly', async () => {
  await assert.rejects(
    fetchHapiFoodPrices({ appIdentifier: '', fetchImpl: async () => response([]) }),
    { status: 503, message: /HAPI_APP_IDENTIFIER/ },
  )
})

test('food prices report an invalid HAPI identifier clearly', async () => {
  await assert.rejects(
    fetchHapiFoodPrices({
      appIdentifier: 'invalid',
      fetchImpl: async () => response([], 403),
    }),
    { status: 502, message: /rejected its app identifier/ },
  )
})
