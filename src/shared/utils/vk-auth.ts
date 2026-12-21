import * as VKID from '@vkid/sdk'

export interface VkUserProfile {
  vkId: string
  name: string
  avatarUrl: string | null
}

const rawAppId = import.meta.env.VITE_VK_APP_ID
const parsedAppId = rawAppId ? Number(rawAppId) : 0

export const isVkConfigured = Number.isInteger(parsedAppId) && parsedAppId > 0

let initialized = false

function ensureVkInit() {
  if (!isVkConfigured || initialized) return
  VKID.Config.init({
    app: parsedAppId,
    redirectUrl: import.meta.env.VITE_VK_REDIRECT_URL || window.location.origin,
    responseMode: VKID.ConfigResponseMode.Callback,
    source: VKID.ConfigSource.LOWCODE,
    scope: '',
  })
  initialized = true
}

export function mountVkOneTap(
  container: HTMLElement,
  onSuccess: (profile: VkUserProfile) => void,
  onError: (message: string) => void,
): () => void {
  if (!isVkConfigured) return () => {}
  ensureVkInit()

  const oneTap = new VKID.OneTap()
  oneTap
    .render({
      container,
      scheme: VKID.Scheme.DARK,
      lang: VKID.Languages.RUS,
      showAlternativeLogin: false,
    })
    .on(VKID.WidgetEvents.ERROR, () => {
      onError('Не удалось авторизоваться через VK ID. Попробуй гостевой вход по имени.')
    })
    .on(VKID.OneTapInternalEvents.LOGIN_SUCCESS, async (payload: { code: string; device_id: string }) => {
      try {
        const authData = await VKID.Auth.exchangeCode(payload.code, payload.device_id)
        const userInfo = await VKID.Auth.userInfo(authData.access_token)
        const user = userInfo.user
        const fullName = [user.first_name, user.last_name].filter(Boolean).join(' ').trim()
        onSuccess({
          vkId: String(user.user_id),
          name: fullName || `VK #${user.user_id}`,
          avatarUrl: user.avatar || null,
        })
      } catch {
        onError('VK ID не вернул профиль. Проверь redirect URL в настройках приложения VK ID.')
      }
    })

  return () => {
    container.innerHTML = ''
  }
}
