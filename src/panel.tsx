// No build step: Orca strips the types and compiles the JSX when the panel loads.
import {
  atom,
  Badge,
  Button,
  Callout,
  Card,
  Code,
  Collapsible,
  derived,
  EmptyState,
  env,
  Heading,
  IconButton,
  Input,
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
  update,
  type PanelContext
} from 'orca'
import { clock, forecast } from './forecast'
import { msg, pickLang, tr, type MessageKey, type Msg } from './i18n'
import {
  ACCESS_KINDS,
  isKey,
  PROVIDERS,
  type ProviderId,
  type ProviderUsage,
  type ServiceInfo,
  type UsageSnapshot,
  type UsageWindow
} from './protocol'

const snapshot = atom<UsageSnapshot | null>(null)
const failure = atom<{ title: MessageKey; text: string } | null>(null)
/** Services whose key is being saved or removed. */
const savingKeys = atom<readonly ProviderId[]>([])
/** API keys being typed. They leave this list when saved, and the worker never sends one back. */
const typedKeys = atom<Partial<Record<ProviderId, string>>>({})
const lang = derived(() => pickLang(read(snapshot)?.language, env.locale))

const t = (key: MessageKey, values?: Record<string, string | number>) => tr(read(lang), msg(key, values))
const say = (m: Msg) => tr(read(lang), m)
/** Orca's locale, for the way it writes times, unless the setting asks for the other language. */
const timeLocale = () => (pickLang('auto', env.locale) === read(lang) ? env.locale : read(lang))

function badgeTone(percent: number): 'success' | 'warning' | 'danger' {
  if (percent >= 90) return 'danger'
  if (percent >= 70) return 'warning'
  return 'success'
}

/** Shows what the worker answers, or why it did not; tells which. */
async function show(answer: Promise<UsageSnapshot>, title: MessageKey = 'workerFailed'): Promise<boolean> {
  try {
    set(snapshot, await answer)
    set(failure, null)
    return true
  } catch (e) {
    set(failure, { title, text: e instanceof Error ? e.message : String(e) })
    return false
  }
}

const refresh = () => show(plugin.request('usage.refresh', undefined, { timeoutMs: 120_000 }))
const showService = (id: ProviderId, shown: boolean) => show(plugin.request('usage.show', { id, shown }))
const typeKey = (id: ProviderId, text: string) => update(typedKeys, (all) => ({ ...all, [id]: text }))

async function saveKey(id: ProviderId, key: string | null): Promise<void> {
  if ((key !== null && !isKey(key)) || read(savingKeys).includes(id)) return
  update(savingKeys, (all) => [...all, id])
  // After a failure the text stays, to try again.
  if (await show(plugin.request('usage.key', { id, key }), 'key.failed')) typeKey(id, '')
  update(savingKeys, (all) => all.filter((other) => other !== id))
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(
    plugin.on('usage.changed', (s) => {
      set(snapshot, s)
      // The worker is there after all.
      if (read(failure)?.title === 'workerFailed') set(failure, null)
    })
  )
  void show(plugin.request('usage.get', { locale: env.locale }, { timeoutMs: 120_000 }))
}

/** `readAt` is null for numbers left from an earlier refresh: they say nothing about what comes. */
function WindowRow({ w, readAt }: { w: UsageWindow; readAt: number | null }) {
  const used = Math.round(w.usedPercent * 10) / 10
  const label = say(w.label)
  const next = readAt === null ? null : forecast(w, readAt)
  // That a limit will last is worth a word only once it looks as if it might not.
  const lasts = next && 'atReset' in next && badgeTone(used) === 'danger' ? next.atReset : null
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
          {lasts !== null ? ` · ${t('atReset', { n: lasts })}` : null}
        </Text>
      ) : w.resetText ? (
        <Text muted size="xs">{t('resetsAt', { when: w.resetText })}</Text>
      ) : null}
      {next && 'runsOutAt' in next ? (
        <Text tone="warning" size="xs">
          {t('runsOutAt', { when: clock(next.runsOutAt, Date.now(), timeLocale()) })}
        </Text>
      ) : null}
    </Stack>
  )
}

function ProviderCard({ p, showFetched, showSource }: { p: ProviderUsage; showFetched: boolean; showSource: boolean }) {
  // Everything is read together, so only numbers left from an earlier refresh need their own time.
  const old = p.status === 'error' && p.windows.length + p.notes.length > 0
  const groups = [...new Set(p.windows.map((w) => w.group ?? ''))]
  const about = [p.source, p.plan ? say(p.plan) : ''].filter(Boolean).join(' · ')
  return (
    // Orca leaves a wide gap below a card's title. Without the line under the name it looks like a
    // hole, so the name then goes into the body.
    <Card {...(showSource ? { title: p.name, description: about } : {})}>
      <Stack gap="sm">
        {showSource ? null : <Heading level={2}>{p.name}</Heading>}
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
                <WindowRow key={w.id} w={w} readAt={p.status === 'ok' ? p.fetchedAt : null} />
              ))}
          </Stack>
        ))}
        {p.notes.map((n, i) => (
          <Text key={i} muted size="xs">
            {say(n)}
          </Text>
        ))}
        {showFetched || old ? (
          <Text muted size="xs">
            {t('fetched')} <RelativeTime at={p.fetchedAt} format="short" />
          </Text>
        ) : null}
      </Stack>
    </Card>
  )
}

function KeyEntry({ s }: { s: ServiceInfo }) {
  const { name, signIn } = PROVIDERS[s.id]
  const typed = read(typedKeys)[s.id] ?? ''
  const saving = read(savingKeys).includes(s.id)
  if (s.hasKey) {
    return (
      <Row justify="end">
        <Button size="sm" variant="ghost" disabled={saving} onPress={() => saveKey(s.id, null)}>
          {t('key.remove')}
        </Button>
      </Row>
    )
  }
  if (!s.shown) return null
  return (
    <Stack gap="xs">
      <Input
        type="password"
        label={t('key.label', { name })}
        labelHidden
        placeholder={t('key.placeholder')}
        value={typed}
        disabled={saving}
        invalid={typed !== '' && !isKey(typed)}
        onChange={(text) => typeKey(s.id, text)}
        onSubmit={(text) => saveKey(s.id, text)}
      />
      <Row justify="between">
        <Text muted size="xs">
          {t('key.from')} <Code>{signIn}</Code>
        </Text>
        <Button size="sm" disabled={saving || !isKey(typed)} onPress={() => saveKey(s.id, typed)}>
          {t('key.save')}
        </Button>
      </Row>
    </Stack>
  )
}

function ServiceRow({ s }: { s: ServiceInfo }) {
  const { name, source, signIn, access } = PROVIDERS[s.id]
  const state = !s.shown ? 'hidden' : access === 'key' && s.state === 'ok' ? 'keySet' : s.state
  return (
    <Stack gap="xs">
      <Row justify="between">
        <Switch label={`${name} (${source})`} checked={s.shown} onChange={(on) => showService(s.id, on)} />
        <Text muted size="xs">
          {t(`state.${state}`)}
        </Text>
      </Row>
      {s.shown && s.state === 'signedOut' && access === 'cli' ? (
        <Text muted size="xs">
          {t('services.signIn')} <Code>{signIn}</Code>
        </Text>
      ) : s.shown && (s.state === 'signedOut' || s.state === 'unavailable') && s.detail ? (
        <Text muted size="xs">{say(s.detail)}</Text>
      ) : null}
      {access === 'key' ? <KeyEntry s={s} /> : null}
    </Stack>
  )
}

function Services({ s }: { s: UsageSnapshot }) {
  return (
    <Collapsible title={t('services.title')} defaultOpen={false}>
      <Stack gap="md">
        {ACCESS_KINDS.map((access) => (
          <Stack key={access} gap="sm">
            <Text size="sm" weight="semibold">
              {t(`services.${access}`)}
            </Text>
            <Text muted size="xs">
              {t(`services.${access}Text`)}
            </Text>
            {s.services
              .filter((v) => PROVIDERS[v.id].access === access)
              .map((v) => (
                <ServiceRow key={v.id} s={v} />
              ))}
          </Stack>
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
        <Callout tone="danger" title={t(error.title)}>
          <Text size="xs">{error.text}</Text>
        </Callout>
      ) : null}
      {waiting ? (
        error ? null : (
          <Skeleton shape="block" lines={6} label={t('loading')} />
        )
      ) : s.providers.length === 0 ? (
        <EmptyState icon="gauge" title={t('emptyTitle')} description={t('emptyText')} />
      ) : (
        s.providers.map((p) => <ProviderCard key={p.id} p={p} showFetched={s.showFetched} showSource={s.showSource} />)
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
