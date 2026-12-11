// No build step: Orca strips the types and compiles the JSX when the panel loads.
import {
  atom,
  Badge,
  Callout,
  Card,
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
  Text,
  type PanelContext
} from 'orca'
import type { ProviderUsage, UsageSnapshot, UsageWindow } from './protocol'

const snapshot = atom<UsageSnapshot | null>(null)
const failure = atom<string | null>(null)

function badgeTone(percent: number): 'success' | 'warning' | 'danger' {
  if (percent >= 90) return 'danger'
  if (percent >= 70) return 'warning'
  return 'success'
}

async function refresh(): Promise<void> {
  try {
    set(failure, null)
    set(snapshot, await plugin.request('usage.refresh', undefined, { timeoutMs: 120_000 }))
  } catch (e) {
    set(failure, e instanceof Error ? e.message : String(e))
  }
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(plugin.on('usage.changed', (s) => set(snapshot, s)))
  plugin
    .request('usage.get', undefined, { timeoutMs: 120_000 })
    .then((s) => set(snapshot, s))
    .catch((e) => set(failure, e instanceof Error ? e.message : String(e)))
}

function WindowRow({ w }: { w: UsageWindow }) {
  const used = Math.round(w.usedPercent * 10) / 10
  return (
    <Stack gap="xs">
      <Row justify="between">
        <Text size="sm">{w.label}</Text>
        <Badge tone={badgeTone(used)}>{`${used}%`}</Badge>
      </Row>
      <Progress label={`${w.label} ${used}%`} labelHidden value={Math.min(100, Math.max(0, used))} />
      {w.resetsAt !== null ? (
        <Text muted size="xs">
          リセットまで <RelativeTime at={w.resetsAt} format="duration" />
        </Text>
      ) : w.resetText ? (
        <Text muted size="xs">{`リセット ${w.resetText}`}</Text>
      ) : null}
    </Stack>
  )
}

function ProviderCard({ p }: { p: ProviderUsage }) {
  const groups: string[] = []
  for (const w of p.windows) if (!groups.includes(w.group ?? '')) groups.push(w.group ?? '')
  return (
    <Card title={p.name} description={[p.source, p.plan].filter(Boolean).join(' · ')}>
      <Stack gap="sm">
        {p.status === 'error' ? (
          <Callout tone="danger" title="取得できませんでした">
            <Text size="xs">{p.error ?? '不明なエラー'}</Text>
          </Callout>
        ) : null}
        {groups.map((g) => (
          <Stack gap="sm">
            {g ? (
              <Text size="xs" weight="semibold" muted>
                {g}
              </Text>
            ) : null}
            {p.windows
              .filter((w) => (w.group ?? '') === g)
              .map((w) => (
                <WindowRow w={w} />
              ))}
          </Stack>
        ))}
        {p.notes.map((n) => (
          <Text muted size="xs">
            {n}
          </Text>
        ))}
        <Text muted size="xs">
          取得 <RelativeTime at={p.fetchedAt} format="short" />
        </Text>
      </Stack>
    </Card>
  )
}

export default function Panel() {
  const s = read(snapshot)
  const error = read(failure)
  return (
    <Stack gap="md">
      <Row justify="between">
        <Heading>AI 使用量</Heading>
        {s?.refreshing ? (
          <Spinner label="取得中" labelHidden />
        ) : (
          <IconButton icon="refresh" label="再取得" tooltip="今すぐ再取得" onPress={refresh} />
        )}
      </Row>
      {error ? (
        <Callout tone="danger" title="ワーカーに接続できませんでした">
          <Text size="xs">{error}</Text>
        </Callout>
      ) : null}
      {!s || s.providers.length === 0 ? (
        <Skeleton shape="block" lines={6} label="使用量を取得中" />
      ) : (
        s.providers.map((p) => <ProviderCard p={p} />)
      )}
      {s?.updatedAt ? (
        <Text muted size="xs">
          最終更新 <RelativeTime at={s.updatedAt} />
          。各 CLI (claude / codex / agy) に自分のログインで問い合わせています。
        </Text>
      ) : null}
    </Stack>
  )
}
