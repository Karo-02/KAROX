import '@/styles/globals.css'
import { createRoot } from 'react-dom/client'
import { App } from '@/options/app'
import { initI18n } from '@/shared/i18n'
import { LocaleProvider } from '@/shared/locale-provider'
import { initTheme } from '@/shared/theme'

initTheme()

const root = document.getElementById('root')
void initI18n().then(() => {
  if (root)
    createRoot(root).render(
      <LocaleProvider>
        <App />
      </LocaleProvider>
    )
})
