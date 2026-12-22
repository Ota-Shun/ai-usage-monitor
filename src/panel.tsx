// No build step: Orca strips the types and compiles the JSX when the panel loads.
import {
  atom,
  Badge,
  Callout,
  Card,
  Code,
  Collapsible,
  derived,
  EmptyState,
  env,
  Heading,
  IconButton,
  plugin,
  Progress,
  read,
  RelativeTime,
  Row,
  set,
  Skeleton,
  Spinner,
  Stack,
  Switch,
  Text,
  type PanelContext
} from 'orca'
import { msg, pickLang, tr, type MessageKey, type Msg } from './i18n'
import { PROVIDERS, type ProviderId, type ProviderUsage, type ServiceInfo, type UsageSnapshot, type UsageWindow } from './protocol'

const snapshot = atom<UsageSnapshot | null>(null)
const failure = atom<string | null>(null)
const lang = derived(() => pickLang(read(snapshot)?.language, env.locale))

const t = (key: MessageKey, values?: Record<string, string | number>) => tr(read(lang), msg(key, values))
const say = (m: Msg) => tr(read(lang), m)

function badgeTone(percent: number): 'success' | 'warning' | 'danger' {
  if (percent >= 90) return 'danger'
  if (percent >= 70) return 'warning'
  return 'success'
}

/** Shows what the worker answers, or why it did not. */
async function show(answer: Promise<UsageSnapshot>): Promise<void> {
  try {
    set(snapshot, await answer)
    set(failure, null)
  } catch (e) {
    set(failure, e instanceof Error ? e.message : String(e))
  }
}

const refresh = () => show(plugin.request('usage.refresh', undefined, { timeoutMs: 120_000 }))
const showService = (id: ProviderId, shown: boolean) => show(plugin.request('usage.show', { id, shown }))

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(plugin.on('usage.changed', (s) => set(snapshot, s)))
  void show(plugin.request('usage.get', { locale: env.locale }, { timeoutMs: 120_000 }))
}

function WindowRow({ w }: { w: UsageWindow }) {
  const used = Math.round(w.usedPercent * 10) / 10
  const label = say(w.label)
  return (
    <Stack gap="xs">
      <Row justify="between">
        <Text size="sm">{label}</Text>
        <Badge tone={badgeTone(used)}>{`${used}%`}</Badge>
      </Row>
      <Progress label={`${label} ${used}%`} labelHidden value={Math.min(100, Math.max(0, used))} />
      {w.resetsAt !== null ? (
        <Text muted size="xs">
          {t('resetsIn')} <RelativeTime at={w.resetsAt} format="duration" />
        </Text>
      ) : w.resetText ? (
        <Text muted size="xs">{t('resetsAt', { when: w.resetText })}</Text>
      ) : null}
    </Stack>
  )
}

function ProviderCard({ p }: { p: ProviderUsage }) {
  const groups = [...new Set(p.windows.map((w) => w.group ?? ''))]
  return (
    <Card title={p.name} description={[p.source, p.plan ? say(p.plan) : ''].filter(Boolean).join(' · ')}>
      <Stack gap="sm">
        {p.status === 'error' ? (
          <Callout tone="danger" title={t('fetchFailed')}>
            {p.error ? <Text size="xs">{say(p.error)}</Text> : null}
          </Callout>
        ) : null}
        {groups.map((g) => (
          <Stack key={g} gap="sm">
            {g ? (
              <Text size="xs" weight="semibold" muted>
                {g}
              </Text>
            ) : null}
            {p.windows
              .filter((w) => (w.group ?? '') === g)
              .map((w) => (
                <WindowRow key={w.id} w={w} />
              ))}
          </Stack>
        ))}
        {p.notes.map((n, i) => (
          <Text key={i} muted size="xs">
            {say(n)}
          </Text>
        ))}
        <Text muted size="xs">
          {t('fetched')} <RelativeTime at={p.fetchedAt} format="short" />
        </Text>
      </Stack>
    </Card>
  )
}

function ServiceRow({ s }: { s: ServiceInfo }) {
  const { name, source, signIn } = PROVIDERS[s.id]
  return (
    <Stack gap="xs">
      <Row justify="between">
        <Switch label={`${name} (${source})`} checked={s.shown} onChange={(on) => showService(s.id, on)} />
        <Text muted size="xs">
          {t(s.shown ? `state.${s.state}` : 'state.hidden')}
        </Text>
      </Row>
      {s.shown && s.state === 'signedOut' ? (
        <Text muted size="xs">
          {t('services.signIn')} <Code>{signIn}</Code>
        </Text>
      ) : s.shown && s.state === 'unavailable' && s.detail ? (
        <Text muted size="xs">{say(s.detail)}</Text>
      ) : null}
    </Stack>
  )
}

function Services({ s }: { s: UsageSnapshot }) {
  return (
    <Collapsible title={t('services.title')} defaultOpen={false}>
      <Stack gap="sm">
        <Text muted size="xs">
          {t('services.text')}
        </Text>
        {s.services.map((v) => (
          <ServiceRow key={v.id} s={v} />
        ))}
      </Stack>
    </Collapsible>
  )
}

export default function Panel() {
  const s = read(snapshot)
  const error = read(failure)
  const waiting = !s || (s.providers.length === 0 && s.refreshing)
  return (
    <Stack gap="md">
      <Row justify="between">
        <Heading>{t('title')}</Heading>
        {s?.refreshing ? (
          <Spinner label={t('loading')} labelHidden />
        ) : (
          <IconButton icon="refresh" label={t('refresh')} tooltip={t('refreshNow')} onPress={refresh} />
        )}
      </Row>
      {error ? (
        <Callout tone="danger" title={t('workerFailed')}>
          <Text size="xs">{error}</Text>
        </Callout>
      ) : null}
      {waiting ? (
        error ? null : (
          <Skeleton shape="block" lines={6} label={t('loading')} />
        )
      ) : s.providers.length === 0 ? (
        <EmptyState icon="gauge" title={t('emptyTitle')} description={t('emptyText')} />
      ) : (
        s.providers.map((p) => <ProviderCard key={p.id} p={p} />)
      )}
      {s ? <Services s={s} /> : null}
      {s?.updatedAt ? (
        <Text muted size="xs">
          {t('lastUpdated')} <RelativeTime at={s.updatedAt} />
        </Text>
      ) : null}
      <Text muted size="xs">
        {t('ownSignIn')}
      </Text>
    </Stack>
  )
}
