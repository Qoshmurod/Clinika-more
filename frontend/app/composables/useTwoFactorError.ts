/** Text for a failed sign-in or authenticator request. */
export function useTwoFactorError() {
  const { t } = useI18n()

  return (e: unknown): string => {
    const err = e as {
      code?: string
      statusCode?: number
      details?: { retryAfterMinutes?: number; attemptsLeft?: number; minutes?: number; serverTime?: string }
    }
    switch (err.code) {
      case 'LOGIN_LOCKED':
        return t('auth.locked', { minutes: err.details?.retryAfterMinutes ?? 15 })
      case 'TWO_FACTOR_LOCKED':
        return t('twoFactor.locked')
      case 'TWO_FACTOR_INVALID':
        return err.details?.attemptsLeft === undefined ? t('twoFactor.codeWrong') : t('auth.codeInvalid', { left: err.details.attemptsLeft })
      case 'TWO_FACTOR_REUSED':
        return t('twoFactor.codeReused')
      case 'TWO_FACTOR_EXPIRED':
        return t('auth.codeExpired')
      case 'TWO_FACTOR_SEND_FAILED':
        return t('auth.codeSendFailed')
      case 'TWO_FACTOR_SETUP_EXPIRED':
        return t('twoFactor.setupExpired')
      case 'TWO_FACTOR_CLOCK':
        return t('twoFactor.clock', {
          minutes: Math.abs(err.details?.minutes ?? 0),
          time: err.details?.serverTime ? new Date(err.details.serverTime).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '',
        })
      case 'TWO_FACTOR_MANDATORY':
        return t('twoFactor.mandatory')
      case 'TWO_FACTOR_CODE_NEEDED':
        return t('twoFactor.codeNeeded')
      case 'PASSWORD_INVALID':
        return t('twoFactor.passwordWrong')
      case 'TOO_MANY_REQUESTS':
        return t('errors.TOO_MANY_REQUESTS')
      case 'FORBIDDEN':
        return t('auth.accountDisabled')
    }
    return err.statusCode === 401 ? t('auth.invalidCredentials') : t('errors.NETWORK_ERROR')
  }
}
