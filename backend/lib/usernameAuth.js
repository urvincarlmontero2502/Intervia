export const USERNAME_PATTERN = /^[a-z0-9_]{3,24}$/

export function normalizeUsername(value) {
  return String(value || '').trim().toLowerCase()
}

export function usernameAuthEmail(username) {
  return `${normalizeUsername(username)}@accounts.intervia.invalid`
}

export function getRegistrationIdentity(emailValue, usernameValue) {
  const email = String(emailValue || '').trim().toLowerCase()
  const username = normalizeUsername(usernameValue)
  if (Boolean(email) === Boolean(username)) return null
  return username ? { username } : { email }
}
