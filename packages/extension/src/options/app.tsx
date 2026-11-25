import { Globe2Icon } from 'lucide-react'
import type * as React from 'react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { GitHubMark } from '@/components/github-mark'
import { buttonVariants } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { TooltipProvider } from '@/components/ui/tooltip'
import { DownloadTab } from '@/options/tabs/download-tab'
import { GeneralTab } from '@/options/tabs/general-tab'
import { HelpTab } from '@/options/tabs/help-tab'
import { IntegrationTab } from '@/options/tabs/integration-tab'
import { supportsBackendConnections } from '@/shared/browser-kind'
import { LINKS } from '@/shared/links'
import { pairingActionFromHash } from '@/shared/pairing-navigation'

export function App(): React.ReactElement {
  const { t } = useTranslation()
  const [tab, setTab] = useState(() =>
    window.location.hash.startsWith('#integration') ? 'integration' : 'general'
  )
  const [pairingAction, setPairingAction] = useState(pairingActionFromHash)
  useEffect(() => {
    const navigate = (): void => {
      if (window.location.hash.startsWith('#integration')) {
        setTab('integration')
        setPairingAction(pairingActionFromHash())
      }
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])
  return (
    <TooltipProvider>
      <div className="min-h-screen w-full bg-background px-4 py-6">
        <div className="mx-auto flex min-h-[720px] w-full max-w-[1120px] flex-col overflow-hidden rounded-[16px] border border-border/70 bg-background shadow-card">
          {/* Titlebar matching Karox redesign */}
          <header className="flex h-[52px] shrink-0 items-center gap-3 border-b border-border/70 px-[18px]">
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              aria-hidden="true"
              className="shrink-0"
            >
              <rect x="1" y="1" width="22" height="22" rx="7" fill="#2E6BEA" />
              <path
                d="M8 6v12M8 13l7-7M11 10l5 8"
                fill="none"
                stroke="#fff"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <h1 className="text-[14px] font-bold text-foreground">
              {t('options.title')}
            </h1>
            <nav
              aria-label="KAROX"
              className="ms-auto flex shrink-0 items-center gap-1"
            >
              <a
                href={LINKS.website}
                target="_blank"
                rel="noreferrer"
                aria-label={t('options.about.website')}
                title={t('options.about.website')}
                className={buttonVariants({
                  size: 'icon-sm',
                  variant: 'ghost',
                })}
              >
                <Globe2Icon aria-hidden="true" />
              </a>
              <a
                href={LINKS.repo}
                target="_blank"
                rel="noreferrer"
                aria-label="GitHub"
                title="GitHub"
                className={buttonVariants({
                  size: 'icon-sm',
                  variant: 'ghost',
                })}
              >
                <GitHubMark />
              </a>
            </nav>
          </header>

          {/* 2-Pane Body: Left Nav Rail (220px) + Right Panel */}
          <Tabs
            orientation="vertical"
            value={tab}
            onValueChange={(value) => {
              setTab(value as string)
              setPairingAction(null)
              window.history.replaceState(null, '', `#${value}`)
            }}
            className="flex min-h-0 flex-1 flex-row gap-0"
          >
            <TabsList className="flex h-full w-[220px] shrink-0 flex-col items-stretch justify-start rounded-none border-e border-border/70 bg-background p-3 group-data-vertical/tabs:h-full group-data-vertical/tabs:w-[220px]">
              <TabsTrigger
                value="general"
                className="h-9 w-full justify-start rounded-[10px] px-3 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-card/50 hover:text-foreground data-active:bg-card data-active:font-semibold data-active:text-foreground dark:data-active:bg-card dark:data-active:text-foreground"
              >
                {t('options.tabs.general')}
              </TabsTrigger>
              {supportsBackendConnections() && (
                <TabsTrigger
                  value="download"
                  className="h-9 w-full justify-start rounded-[10px] px-3 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-card/50 hover:text-foreground data-active:bg-card data-active:font-semibold data-active:text-foreground dark:data-active:bg-card dark:data-active:text-foreground"
                >
                  {t('options.tabs.download')}
                </TabsTrigger>
              )}
              {supportsBackendConnections() && (
                <TabsTrigger
                  value="integration"
                  className="h-9 w-full justify-start rounded-[10px] px-3 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-card/50 hover:text-foreground data-active:bg-card data-active:font-semibold data-active:text-foreground dark:data-active:bg-card dark:data-active:text-foreground"
                >
                  {t('options.tabs.integration')}
                </TabsTrigger>
              )}
              <TabsTrigger
                value="help"
                className="h-9 w-full justify-start rounded-[10px] px-3 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-card/50 hover:text-foreground data-active:bg-card data-active:font-semibold data-active:text-foreground dark:data-active:bg-card dark:data-active:text-foreground"
              >
                {t('options.tabs.help')}
              </TabsTrigger>
            </TabsList>

            <div className="min-w-0 flex-1 overflow-auto bg-card px-6 py-6 md:px-8">
              <div className="max-w-[680px]">
                <TabsContent value="general" className="mt-0">
                  <GeneralTab />
                </TabsContent>
                {supportsBackendConnections() && (
                  <TabsContent value="download" className="mt-0">
                    <DownloadTab />
                  </TabsContent>
                )}
                {supportsBackendConnections() && (
                  <TabsContent value="integration" className="mt-0">
                    <IntegrationTab
                      pairingAction={pairingAction}
                      onPairingActionHandled={() => setPairingAction(null)}
                    />
                  </TabsContent>
                )}
                <TabsContent value="help" className="mt-0">
                  <HelpTab />
                </TabsContent>
              </div>
            </div>
          </Tabs>
        </div>
      </div>
    </TooltipProvider>
  )
}
