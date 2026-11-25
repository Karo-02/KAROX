import { DisclaimerStep } from '@renderer/components/onboarding/disclaimer-step'
import { OnboardingLanguageSelect } from '@renderer/components/onboarding/onboarding-language-select'
import { OnboardingSurface } from '@renderer/components/onboarding/onboarding-surface'
import { WindowChrome } from '@renderer/components/window-chrome/window-chrome'
import { APP_NAME } from '@shared/constants'

export function OnboardingWindow() {
  return (
    <OnboardingSurface>
      <WindowChrome
        title={APP_NAME}
        variant="titled"
        compact
        maximizable={false}
        actionsPosition="end"
      >
        <OnboardingLanguageSelect />
      </WindowChrome>
      <DisclaimerStep />
    </OnboardingSurface>
  )
}
