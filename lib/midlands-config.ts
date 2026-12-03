export function midlandsFeedConfigured() {
  return Boolean(process.env.TFWM_APP_ID && process.env.TFWM_APP_KEY)
}
