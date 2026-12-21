import { STORES, type ItemRecord, type ParticipantRecord, type SettlementRecord, type StoreId } from '@/shared/types/party'
import { formatRub } from './format'

export interface MemberBalance {
  participant: ParticipantRecord
  share: number
  paid: number
  net: number // positive = should receive, negative = owes
}

export interface DebtTransfer {
  from: ParticipantRecord
  to: ParticipantRecord
  amount: number
  paid: boolean
}

export interface SplitSummary {
  totalPlanned: number
  totalPurchased: number
  totalWithPayer: number
  unassignedPaidTotal: number
  balances: MemberBalance[]
  transfers: DebtTransfer[]
  byStore: Record<StoreId, { count: number; total: number; purchasedCount: number }>
}

export function calcItemLineTotal(item: Pick<ItemRecord, 'price' | 'quantity' | 'unit'>): number {
  const price = Math.max(0, Number(item.price) || 0)
  const qty = Math.max(0, Number(item.quantity) || 0)
  // For г / мл, quantity is package weight/volume and price is for the whole pack
  if (item.unit === 'г' || item.unit === 'мл') {
    return Math.round(price)
  }
  return Math.round(price * Math.max(0.1, qty))
}

export function getItemSplitMembers(
  item: ItemRecord,
  participants: ParticipantRecord[],
): string[] {
  const validIds = new Set(participants.map((p) => p.id))
  if (item.splitMode === 'personal') {
    return validIds.has(item.addedBy) ? [item.addedBy] : participants.map((p) => p.id)
  }
  if (item.splitMode === 'custom') {
    const filtered = item.splitMemberIds.filter((id) => validIds.has(id))
    return filtered.length > 0 ? filtered : participants.map((p) => p.id)
  }
  return participants.map((p) => p.id)
}

export function calculateSplit(
  participants: ParticipantRecord[],
  items: ItemRecord[],
  settlements: SettlementRecord[],
): SplitSummary {
  const byStore: Record<StoreId, { count: number; total: number; purchasedCount: number }> = {
    kb: { count: 0, total: 0, purchasedCount: 0 },
    bristol: { count: 0, total: 0, purchasedCount: 0 },
    pyaterochka: { count: 0, total: 0, purchasedCount: 0 },
    other: { count: 0, total: 0, purchasedCount: 0 },
  }

  const shareMap = new Map<string, number>()
  const paidMap = new Map<string, number>()
  for (const p of participants) {
    shareMap.set(p.id, 0)
    paidMap.set(p.id, 0)
  }

  let totalPlanned = 0
  let totalPurchased = 0
  let totalWithPayer = 0
  let unassignedPaidTotal = 0

  const approvedItems = items.filter((i) => i.status !== 'proposed')
  for (const item of approvedItems) {
    const lineTotal = calcItemLineTotal(item)
    totalPlanned += lineTotal
    byStore[item.store].count += 1
    byStore[item.store].total += lineTotal
    if (item.purchased) {
      totalPurchased += lineTotal
      byStore[item.store].purchasedCount += 1
    }

    const targets = getItemSplitMembers(item, participants)
    if (targets.length > 0) {
      const perPerson = lineTotal / targets.length
      for (const memberId of targets) {
        shareMap.set(memberId, (shareMap.get(memberId) ?? 0) + perPerson)
      }
    }

    if (item.paidBy && paidMap.has(item.paidBy)) {
      paidMap.set(item.paidBy, (paidMap.get(item.paidBy) ?? 0) + lineTotal)
      totalWithPayer += lineTotal
    } else if (lineTotal > 0) {
      unassignedPaidTotal += lineTotal
    }
  }

  const balances: MemberBalance[] = participants.map((participant) => {
    const share = Math.round(shareMap.get(participant.id) ?? 0)
    const paid = Math.round(paidMap.get(participant.id) ?? 0)
    return {
      participant,
      share,
      paid,
      net: paid - share,
    }
  })

  // Compute minimal transfers only among balances where someone actually paid
  const paidSettlementSet = new Set(
    settlements
      .filter((s) => s.paid)
      .map((s) => `${s.fromParticipantId}->${s.toParticipantId}`),
  )

  const transfers: DebtTransfer[] = []
  if (totalWithPayer > 0) {
    // Recompute exact balances based ONLY on items that have a payer assigned
    const paidOnlyShare = new Map<string, number>()
    const paidOnlyPaid = new Map<string, number>()
    for (const p of participants) {
      paidOnlyShare.set(p.id, 0)
      paidOnlyPaid.set(p.id, 0)
    }

    for (const item of approvedItems) {
      if (!item.paidBy || !paidOnlyPaid.has(item.paidBy)) continue
      const lineTotal = calcItemLineTotal(item)
      paidOnlyPaid.set(item.paidBy, (paidOnlyPaid.get(item.paidBy) ?? 0) + lineTotal)
      const targets = getItemSplitMembers(item, participants)
      if (targets.length > 0) {
        const each = lineTotal / targets.length
        for (const id of targets) {
          paidOnlyShare.set(id, (paidOnlyShare.get(id) ?? 0) + each)
        }
      }
    }

    const debtors: { participant: ParticipantRecord; amount: number }[] = []
    const creditors: { participant: ParticipantRecord; amount: number }[] = []

    for (const p of participants) {
      const net = (paidOnlyPaid.get(p.id) ?? 0) - (paidOnlyShare.get(p.id) ?? 0)
      if (net < -1) {
        debtors.push({ participant: p, amount: -net })
      } else if (net > 1) {
        creditors.push({ participant: p, amount: net })
      }
    }

    debtors.sort((a, b) => b.amount - a.amount)
    creditors.sort((a, b) => b.amount - a.amount)

    let i = 0
    let j = 0
    while (i < debtors.length && j < creditors.length) {
      const amount = Math.min(debtors[i].amount, creditors[j].amount)
      const rounded = Math.round(amount)
      if (rounded >= 1) {
        const key = `${debtors[i].participant.id}->${creditors[j].participant.id}`
        transfers.push({
          from: debtors[i].participant,
          to: creditors[j].participant,
          amount: rounded,
          paid: paidSettlementSet.has(key),
        })
      }
      debtors[i].amount -= amount
      creditors[j].amount -= amount
      if (debtors[i].amount < 1) i++
      if (creditors[j].amount < 1) j++
    }
  }

  return {
    totalPlanned: Math.round(totalPlanned),
    totalPurchased: Math.round(totalPurchased),
    totalWithPayer: Math.round(totalWithPayer),
    unassignedPaidTotal: Math.round(unassignedPaidTotal),
    balances,
    transfers,
    byStore,
  }
}

export function buildItemsOnlyText(
  partyTitle: string,
  items: ItemRecord[],
  onlyUnpurchased = false,
): string {
  const list = onlyUnpurchased ? items.filter((i) => !i.purchased) : items
  const header = onlyUnpurchased ? `${partyTitle} — осталось купить` : `${partyTitle} — список`
  if (list.length === 0) return `${header}\n(пусто)`

  const lines: string[] = [header]
  for (const storeId of ['kb', 'bristol', 'pyaterochka', 'other'] as StoreId[]) {
    const group = list.filter((i) => i.store === storeId)
    if (group.length === 0) continue
    lines.push('')
    lines.push(`${STORES[storeId].name}:`)
    for (const item of group) {
      const unit = item.unit || 'шт'
      const qty =
        unit !== 'шт' || item.quantity !== 1 ? ` — ${item.quantity} ${unit}` : ''
      const mark = item.purchased ? '[куплено] ' : ''
      lines.push(`- ${mark}${item.title}${qty}`)
    }
  }
  return lines.join('\n')
}

export function buildItemsWithPricesText(
  partyTitle: string,
  items: ItemRecord[],
  summary: SplitSummary,
): string {
  if (items.length === 0) return `${partyTitle}\nСписок пуст`

  const lines: string[] = [partyTitle, `Итого: ${formatRub(summary.totalPlanned)}`]
  for (const storeId of ['kb', 'bristol', 'pyaterochka', 'other'] as StoreId[]) {
    const group = items.filter((i) => i.store === storeId)
    if (group.length === 0) continue
    lines.push('')
    lines.push(`${STORES[storeId].name} (${formatRub(summary.byStore[storeId].total)}):`)
    for (const item of group) {
      const unit = item.unit || 'шт'
      const total = calcItemLineTotal(item)
      const qtyPart =
        unit !== 'шт' || item.quantity !== 1 ? ` (${item.quantity} ${unit})` : ''
      const pricePart = total > 0 ? ` — ${formatRub(total)}` : ''
      lines.push(`- ${item.title}${qtyPart}${pricePart}`)
    }
  }
  return lines.join('\n')
}

export function buildTransfersOnlyText(partyTitle: string, summary: SplitSummary): string {
  const lines: string[] = [`${partyTitle} — расчёт`, `Итого: ${formatRub(summary.totalPlanned)}`]

  if (summary.transfers.length > 0) {
    lines.push('')
    lines.push('Переводы:')
    for (const t of summary.transfers) {
      const status = t.paid ? '[оплачено] ' : ''
      const phone = t.to.sbpPhone ? ` (СБП: ${t.to.sbpPhone})` : ''
      lines.push(`${status}${t.from.name} -> ${t.to.name}: ${formatRub(t.amount)}${phone}`)
    }
  } else if (summary.balances.length > 0) {
    lines.push('')
    lines.push('Доля каждого:')
    for (const b of summary.balances) {
      lines.push(`- ${b.participant.name}: ${formatRub(b.share)}`)
    }
  }
  return lines.join('\n')
}

export function buildChatSummaryText(
  partyTitle: string,
  shareUrl: string,
  summary: SplitSummary,
  extra?: { location?: string; locationNote?: string; items?: ItemRecord[] },
): string {
  const lines: string[] = [partyTitle]
  if (extra?.location) {
    lines.push(`Место: ${extra.location}${extra.locationNote ? ` (${extra.locationNote})` : ''}`)
  }
  lines.push(`Итого: ${formatRub(summary.totalPlanned)}`)

  const activeStores = (['kb', 'bristol', 'pyaterochka', 'other'] as StoreId[]).filter(
    (s) => summary.byStore[s].count > 0,
  )
  if (activeStores.length > 0) {
    lines.push('')
    for (const s of activeStores) {
      lines.push(`- ${STORES[s].name}: ${formatRub(summary.byStore[s].total)} (${summary.byStore[s].count} поз.)`)
    }
  }

  if (summary.transfers.length > 0) {
    lines.push('')
    lines.push('Переводы:')
    for (const t of summary.transfers) {
      const status = t.paid ? '[оплачено] ' : ''
      const phone = t.to.sbpPhone ? ` (${t.to.sbpPhone})` : ''
      lines.push(`${status}${t.from.name} -> ${t.to.name}: ${formatRub(t.amount)}${phone}`)
    }
  } else if (summary.balances.length > 0) {
    lines.push('')
    lines.push('Доля каждого:')
    for (const b of summary.balances) {
      lines.push(`- ${b.participant.name}: ${formatRub(b.share)}`)
    }
  }

  lines.push('')
  lines.push(shareUrl)
  return lines.join('\n')
}
