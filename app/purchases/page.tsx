'use client'

import { useEffect, useMemo, useRef, useState, createRef } from 'react'
import Link from 'next/link'
import { supabase } from '../../lib/supabase'
import { getRole } from '../../lib/auth'
import { SmartCombobox } from '../../components/ui/smart-combobox'
import { ImportCSVDialog } from '../../components/ui/ImportCSVDialog'
import { NewItemDialog } from '../../components/ui/new-item-dialog'
import { ParsedRow } from '../../lib/csv-parser'
import { searchItems as searchItemsShared } from '../../lib/item-search'
import {
  Plus,
  Trash2,
  Save,
  X,
  Upload,
  Pencil,
  AlertTriangle,
} from 'lucide-react'

type Party = {
  party_id: number
  party_name: string
  party_type: 'Customer' | 'Supplier'
  purchase_prefix?: string | null
}

type Item = {
  item_id: number
  sku: string
  current_stock: number
  cost_price: number
  selling_price: number
  quality?: string | null
  variant?: string | null
}

type PurchaseRow = {
  rowId: number
  item_id: number | null
  sku: string
  brand_id: number | null
  model_id: number | null
  part_id: number | null
  brand_code: string | null
  model_name: string | null
  part_code: string | null
  quality: string
  variant: string | null
  color: string | null
  network: string | null
  year: string | null
  flag: string | null
  quantity: number
  rate: number
  amount: number
  is_general_item?: boolean
  category_code?: string | null
}

type PurchaseHeader = {
  purchase_id: number
  party_id: number
  invoice_no: string
  purchase_date: string
  total_amount: number
  freight_charges: number
  cash_paid: number
}

type PickedSupplier = {
  id: number | null
  label: string
  isNew: boolean
}

function emptyRow(rowId: number): PurchaseRow {
  return {
    rowId,
    item_id: null,
    sku: '',
    brand_id: null,
    model_id: null,
    part_id: null,
    brand_code: null,
    model_name: null,
    part_code: null,
    quality: 'Normal',
    variant: null,
    color: null,
    network: null,
    year: null,
    flag: null,
    quantity: 0,
    rate: 0,
    amount: 0,
    is_general_item: false,
    category_code: null,
  }
}

export default function PurchaseEntryPage() {
  const isOwner = getRole() === 'owner'
  const [suppliers, setSuppliers] = useState<Party[]>([])
  const [recentPurchases, setRecentPurchases] = useState<PurchaseHeader[]>([])
  const [recentLineCounts, setRecentLineCounts] = useState<Record<number, number>>({})

  const [rowItemOptions, setRowItemOptions] = useState<Record<number, Item[]>>({})

  const [pickedSupplier, setPickedSupplier] = useState<PickedSupplier>({
    id: null,
    label: '',
    isNew: false,
  })
  const [invoiceNo, setInvoiceNo] = useState('')
  const [purchaseDate, setPurchaseDate] = useState(
    new Date().toISOString().slice(0, 10)
  )

  const [rows, setRows] = useState<PurchaseRow[]>([emptyRow(1)])
  const [nextRowId, setNextRowId] = useState(2)

  const [pendingFocusRowId, setPendingFocusRowId] = useState<number | null>(null)

  const itemRefs = useRef<
    Record<number, React.RefObject<HTMLInputElement | null>>
  >({})

  function getItemRef(
    rowId: number
  ): React.RefObject<HTMLInputElement | null> {
    if (!itemRefs.current[rowId]) {
      itemRefs.current[rowId] = createRef<HTMLInputElement>()
    }
    return itemRefs.current[rowId]
  }

  const [freight, setFreight] = useState('0')
  const [cashPaid, setCashPaid] = useState('0')
  const [cashPaidTouched, setCashPaidTouched] = useState(false)

  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [showImport, setShowImport] = useState(false)
  const [importing, setImporting] = useState(false)

  const [showNewItem, setShowNewItem] = useState(false)
  const [newItemRowId, setNewItemRowId] = useState<number | null>(null)
  const [newItemInitialText, setNewItemInitialText] = useState('')

  const [confirmDelete, setConfirmDelete] = useState<PurchaseHeader | null>(null)
  const [deleting, setDeleting] = useState(false)

  const freightInputRef = useRef<HTMLInputElement>(null)
  const invoiceInputRef = useRef<HTMLInputElement>(null)
  const qtyRefs = useRef<Record<number, HTMLInputElement | null>>({})

  useEffect(() => {
    loadData()
  }, [])

  useEffect(() => {
    if (pendingFocusRowId == null) return
    const el = itemRefs.current[pendingFocusRowId]?.current
    if (el) {
      el.focus()
      setPendingFocusRowId(null)
    }
  }, [pendingFocusRowId, rows])

  async function loadData() {
    const [p, r] = await Promise.all([
      supabase
        .from('parties')
        .select('*')
        .eq('party_type', 'Supplier')
        .order('party_name'),
      supabase
        .from('purchases')
        .select('*')
        .order('purchase_id', { ascending: false })
        .limit(10),
    ])
    setSuppliers(p.data || [])
    setRecentPurchases(r.data || [])

    if (r.data && r.data.length > 0) {
      const ids = r.data.map((x: any) => x.purchase_id)
      const { data: counts, error } = await supabase.rpc('purchase_line_counts', {
        p_ids: ids,
      })
      if (error) {
        console.error('purchase_line_counts RPC error:', error)
      }
      const map: Record<number, number> = {}
      for (const row of (counts as any[]) || []) {
        map[row.purchase_id] = Number(row.line_count)
      }
      setRecentLineCounts(map)
    } else {
      setRecentLineCounts({})
    }
  }

  const supplierOptions = suppliers.map((s) => ({
    value: s.party_id,
    label: s.party_name,
  }))

  async function suggestInvoiceNo(partyId: number, partyName: string, prefix?: string | null) {
    try {
      const { count } = await supabase
        .from('purchases')
        .select('purchase_id', { count: 'exact', head: true })
        .eq('party_id', partyId)

      const next = (count || 0) + 1
      const pfx = (prefix || partyName.slice(0, 2)).toUpperCase()
      setInvoiceNo(`${pfx}-${next}`)
    } catch (e) {
      console.error('suggestInvoiceNo failed:', e)
    }
  }

  async function searchItems(rowId: number, query: string) {
    if (!query || query.trim().length < 2) {
      setRowItemOptions((prev) => ({ ...prev, [rowId]: [] }))
      return
    }

    const results = await searchItemsShared(query)
    const items = results as Item[]
    setRowItemOptions((prev) => ({ ...prev, [rowId]: items }))
  }

  function openNewItemDialog(rowId: number, initialText: string) {
    setNewItemRowId(rowId)
    setNewItemInitialText(initialText)
    setShowNewItem(true)
  }

  async function handleNewItemCreated(item: {
    item_id: number
    sku: string
    is_phone_part: boolean
  }) {
    if (newItemRowId == null) return

    const { data } = await supabase
      .from('items')
      .select('item_id, sku, current_stock, cost_price, selling_price, quality, variant')
      .eq('item_id', item.item_id)
      .single()

    const full = (data as Item) || null

    updateRow(newItemRowId, {
      item_id: item.item_id,
      sku: item.sku,
      quantity: 1,
      rate: full?.cost_price || 0,
      amount: Number(full?.cost_price || 0),
    })

    setShowNewItem(false)
    setNewItemRowId(null)
    setNewItemInitialText('')
  }

  function addRow(): number {
    const newId = nextRowId
    setRows((prev) => [...prev, emptyRow(newId)])
    setNextRowId((n) => n + 1)
    setPendingFocusRowId(newId)
    return newId
  }

  function removeRow(rowId: number) {
    if (rows.length === 1) {
      setRows([emptyRow(1)])
      return
    }
    setRows(rows.filter((r) => r.rowId !== rowId))
    setRowItemOptions((prev) => {
      const next = { ...prev }
      delete next[rowId]
      return next
    })
  }

  function updateRow(rowId: number, patch: Partial<PurchaseRow>) {
    setRows((prev) =>
      prev.map((r) => {
        if (r.rowId !== rowId) return r
        const merged = { ...r, ...patch }
        merged.amount = Number(merged.quantity) * Number(merged.rate)
        return merged
      })
    )
  }

  function handleItemSelect(rowId: number, itemId: number) {
    const rowOptions = rowItemOptions[rowId] || []
    const item = rowOptions.find((i) => i.item_id === itemId)
    if (!item) return
    setRows((prev) =>
      prev.map((r) => {
        if (r.rowId !== rowId) return r
        const newRate = item.cost_price > 0 ? item.cost_price : 0
        return {
          ...r,
          item_id: item.item_id,
          sku: item.sku,
          brand_id: null,
          model_id: null,
          part_id: null,
          brand_code: null,
          model_name: null,
          part_code: null,
          quality: 'Normal',
          variant: null,
          color: null,
          network: null,
          year: null,
          flag: null,
          rate: newRate,
          amount: Number(r.quantity) * Number(newRate),
        }
      })
    )
  }

  function handleItemTab(row: PurchaseRow, idx: number) {
    const isLastRow = idx === rows.length - 1
    if (!isLastRow) return
    if (row.item_id || row.sku) {
      addRow()
    } else {
      setTimeout(() => freightInputRef.current?.focus(), 0)
    }
  }

  function handleRateTab(rowId: number, idx: number, e: React.KeyboardEvent) {
    const isLastRow = idx === rows.length - 1
    if (!isLastRow) return
    const row = rows[idx]
    if (row.item_id || row.sku) {
      e.preventDefault()
      addRow()
    } else {
      e.preventDefault()
      const saveBtn = document.getElementById('save-purchase-btn')
      saveBtn?.focus()
    }
  }

  async function handleCSVImport(
    matched: ParsedRow[],
    newItems: ParsedRow[],
    margin: number
  ) {
    setMessage('')
    setImporting(true)

    try {
      const [brandsRes, modelsRes, partsRes] = await Promise.all([
        supabase.from('brands').select('brand_id, brand_code'),
        supabase.from('models').select('model_id, brand_id, model_name, network'),
        supabase.from('part_types').select('part_id, part_code'),
      ])

      const brands = (brandsRes.data as any[]) || []
      const models = (modelsRes.data as any[]) || []
      const parts = (partsRes.data as any[]) || []

      const brandByCode: Record<string, number> = {}
      for (const b of brands) {
        brandByCode[String(b.brand_code).toUpperCase()] = b.brand_id
      }

      const modelKey = (brandId: number, name: string, net: string | null) =>
        `${brandId}::${name.toUpperCase()}::${(net || '').toUpperCase()}`

      const modelByKey: Record<string, number> = {}
      for (const m of models) {
        modelByKey[modelKey(m.brand_id, m.model_name, m.network)] = m.model_id
      }

      const partByCode: Record<string, number> = {}
      for (const p of parts) {
        partByCode[String(p.part_code).toUpperCase()] = p.part_id
      }

      const finalRows: PurchaseRow[] = []
      let nextId = nextRowId

      for (const r of matched) {
        if (!r.matchedItemId || !r.matchedItemSku) continue
        finalRows.push({
          ...emptyRow(nextId++),
          item_id: r.matchedItemId,
          sku: r.matchedItemSku,
          quality: r.quality || 'Normal',
          variant: r.variant || null,
          color: r.color || null,
          network: r.network || null,
          year: r.year || null,
          flag: r.flag || null,
          quantity: r.qty,
          rate: r.rate,
          amount: Number((r.qty * r.rate).toFixed(2)),
          is_general_item: r.is_general_item || false,
          category_code: r.category_code || null,
        })
      }

      for (const r of newItems) {
        if (r.is_general_item) {
          if (!r.generatedSku) continue
          finalRows.push({
            ...emptyRow(nextId++),
            item_id: null,
            sku: r.generatedSku,
            quality: 'Normal',
            quantity: r.qty,
            rate: r.rate,
            amount: Number((r.qty * r.rate).toFixed(2)),
            is_general_item: true,
            category_code: r.category_code || null,
          })
          continue
        }

        if (!r.generatedSku || !r.brandCode || !r.partCode)
          continue

        const brandCode = r.brandCode.toUpperCase()
        const partCode = r.partCode.toUpperCase()
        const brandId = brandByCode[brandCode] || null
        const modelId = r.modelName && brandId
          ? modelByKey[modelKey(brandId, r.modelName, r.network)] || null
          : null
        const partId = partByCode[partCode] || null

        finalRows.push({
          ...emptyRow(nextId++),
          item_id: r.matchedItemId || null,
          sku: r.generatedSku,
          brand_id: brandId,
          model_id: modelId,
          part_id: partId,
          brand_code: brandCode,
          model_name: r.modelName,
          part_code: partCode,
          quality: r.quality || 'Normal',
          variant: r.variant || null,
          color: r.color || null,
          network: r.network || null,
          year: r.year || null,
          flag: r.flag || null,
          quantity: r.qty,
          rate: r.rate,
          amount: Number((r.qty * r.rate).toFixed(2)),
          is_general_item: false,
          category_code: null,
        })
      }

      setRows((prev) => {
        const cleaned = prev.filter(
          (p) => p.item_id !== null || p.sku !== '' || p.quantity > 0
        )
        return [...cleaned, ...finalRows]
      })
      setNextRowId(nextId)

      setMessage(
        `Imported ${finalRows.length} rows. Nothing saved yet — review and click Save Purchase.`
      )
    } catch (e: any) {
      console.error('IMPORT CRASH:', e)
      setMessage('Import error: ' + (e.message || 'unknown'))
    } finally {
      setImporting(false)
    }
  }

  async function handleSkipRows(skipped: ParsedRow[]) {
    if (skipped.length === 0) return
    const supplierId = pickedSupplier.id || null
    const invoice = invoiceNo.trim() || null

    const rows = skipped.map((r) => ({
      import_context: 'purchase',
      party_id: supplierId,
      invoice_no: invoice,
      raw_description: r.rawDescription,
      raw_type: r.rawType,
      quality: r.quality,
      qty: r.qty,
      rate: r.rate,
      error_message: r.errorMessage || 'Skipped by user',
      resolved: false,
    }))

    const { error } = await supabase.from('skipped_import_rows').insert(rows)
    if (error) {
      console.error('Failed to save skipped rows:', error.message)
      setMessage(`Warning: ${rows.length} skipped row(s) could not be saved.`)
    }
  }

  const subtotal = rows.reduce((s, r) => s + (r.amount || 0), 0)
  const freightNum = parseFloat(freight) || 0
  const total = subtotal + freightNum

  useEffect(() => {
    if (!cashPaidTouched) {
      setCashPaid(total.toFixed(2))
    }
  }, [total, cashPaidTouched])

  const costPredictions = useMemo(() => {
    const validRows = rows.filter(
      (r) => r.item_id && r.quantity > 0 && r.rate > 0
    )
    const validSubtotal = validRows.reduce((s, r) => s + r.amount, 0)

    const map = new Map<
      number,
      { old_cost: number; new_cost: number; old_stock: number; change: number }
    >()

    for (const r of validRows) {
      if (!r.item_id) continue
      const rowOptions = rowItemOptions[r.rowId] || []
      const item = rowOptions.find((i) => i.item_id === r.item_id)
      if (!item) continue

      const share =
        validSubtotal > 0 ? (r.amount / validSubtotal) * freightNum : 0
      const effectiveRate = r.rate + share / r.quantity

      const old_stock = item.current_stock
      const old_cost = item.cost_price

      let new_cost: number
      if (old_stock <= 0) {
        new_cost = effectiveRate
      } else {
        new_cost =
          (old_stock * old_cost + r.quantity * effectiveRate) /
          (old_stock + r.quantity)
      }

      map.set(r.rowId, {
        old_cost,
        new_cost,
        old_stock,
        change: new_cost - old_cost,
      })
    }

    return map
  }, [rows, rowItemOptions, freightNum])

  async function ensureSupplier(): Promise<number | null> {
    if (pickedSupplier.isNew && pickedSupplier.label) {
      const { data, error } = await supabase
        .from('parties')
        .insert({
          party_name: pickedSupplier.label,
          party_type: 'Supplier',
          current_balance: 0,
        })
        .select()
        .single()
      if (error) {
        setMessage('Supplier error: ' + error.message)
        return null
      }
      return data.party_id
    }
    return pickedSupplier.id
  }

  async function savePurchase() {
    setMessage('')

    if (!pickedSupplier.label) {
      setMessage('Please select or enter a Supplier.')
      return
    }

    const validRows = rows.filter(
      (r) => (r.item_id || r.sku) && r.quantity > 0 && r.rate > 0
    )
    if (validRows.length === 0) {
      setMessage('Add at least one item with quantity and rate.')
      return
    }

    setSaving(true)

    const supplierId = await ensureSupplier()
    if (!supplierId) {
      setSaving(false)
      return
    }

    const [brandsRes, modelsRes, partsRes] = await Promise.all([
      supabase.from('brands').select('brand_id, brand_code'),
      supabase.from('models').select('model_id, brand_id, model_name, network'),
      supabase.from('part_types').select('part_id, part_code'),
    ])

    const brandById: Record<number, string> = {}
    for (const b of brandsRes.data || []) {
      brandById[b.brand_id] = String(b.brand_code).toUpperCase()
    }
    const partById: Record<number, string> = {}
    for (const p of partsRes.data || []) {
      partById[p.part_id] = String(p.part_code).toUpperCase()
    }
    const modelById: Record<number, { brand_id: number; model_name: string; network: string | null }> = {}
    for (const m of modelsRes.data || []) {
      modelById[m.model_id] = {
        brand_id: m.brand_id,
        model_name: m.model_name,
        network: m.network,
      }
    }

    const existingItemIds = validRows
      .filter((r) => r.item_id)
      .map((r) => r.item_id as number)

    const itemDetail: Record<
      number,
      {
        item_id: number
        sku: string
        brand_id: number | null
        model_id: number | null
        part_id: number | null
        quality: string
        variant: string | null
        color: string | null
        flag: string | null
        year: string | null
      }
    > = {}

    if (existingItemIds.length > 0) {
      const { data: itemRows } = await supabase
        .from('items')
        .select('item_id, sku, brand_id, model_id, part_id, quality, variant, color, flag, year')
        .in('item_id', existingItemIds)
      for (const it of itemRows || []) {
        itemDetail[it.item_id] = it
      }
    }

    const validSubtotal = validRows.reduce((s, r) => s + r.amount, 0)

    type PayloadLine = {
      sku: string
      brand_code: string | null
      model_name: string | null
      part_code: string | null
      network: string | null
      flag: string | null
      year: string | null
      quality: string
      variant: string | null
      color: string | null
      quantity: number
      rate: number
      invoice_rate: number
      amount: number
      is_general_item: boolean
      category_code: string | null
    }
    const payloadLines: PayloadLine[] = []

    for (const r of validRows) {
      let brand_code: string | null = null
      let model_name: string | null = null
      let part_code: string | null = null
      let network: string | null = null
      let flag: string | null = null
      let year: string | null = null
      let quality: string = r.quality || 'Normal'
      let variant: string | null = r.variant || null
      let color: string | null = r.color || null

      let sku: string = r.sku || ''
      const is_gen = !!r.is_general_item
      const cat_code = r.category_code || null

      if (r.item_id) {
        const it = itemDetail[r.item_id]
        if (!it) {
          setMessage(`Row ${r.rowId}: item not found.`)
          setSaving(false)
          return
        }
        sku = it.sku
        if (it.brand_id) brand_code = brandById[it.brand_id] || null
        if (it.part_id) part_code = partById[it.part_id] || null
        if (it.model_id && modelById[it.model_id]) {
          model_name = modelById[it.model_id].model_name
          network = modelById[it.model_id].network
        }
        quality = it.quality || quality
        variant = it.variant ?? variant
        color = it.color ?? color
        flag = it.flag ?? flag
        year = it.year ?? year
      } else if (is_gen) {
        if (!r.sku) {
          setMessage(`Row ${r.rowId}: missing SKU for general item.`)
          setSaving(false)
          return
        }
      } else {
        if (!r.sku || !r.brand_code || !r.part_code) {
          setMessage(
            `Row ${r.rowId}: missing SKU or brand/part info. Please pick an existing SKU.`
          )
          setSaving(false)
          return
        }
        brand_code = r.brand_code.toUpperCase()
        part_code = r.part_code.toUpperCase()
        model_name = r.model_name
        network = r.network
        flag = r.flag || null
        year = r.year || null
      }

      const share =
        validSubtotal > 0 ? (r.amount / validSubtotal) * freightNum : 0
      const effectiveRate = r.rate + share / r.quantity
      const lineAmount = Number((effectiveRate * r.quantity).toFixed(2))

      payloadLines.push({
        sku,
        brand_code,
        model_name,
        part_code,
        network,
        flag,
        year,
        quality,
        variant,
        color,
        quantity: r.quantity,
        rate: Number(effectiveRate.toFixed(4)),
        invoice_rate: Number(r.rate.toFixed(4)),
        amount: lineAmount,
        is_general_item: is_gen,
        category_code: cat_code,
      })
    }

    const { data: purchaseIdRaw, error: rpcErr } = await supabase.rpc(
      'save_purchase_full',
      {
        p_party_id: supplierId,
        p_invoice_no: invoiceNo.trim() || '',
        p_purchase_date: purchaseDate,
        p_freight: freightNum,
        p_cash_paid: parseFloat(cashPaid) || 0,
        p_items: payloadLines as any,
      }
    )

    if (rpcErr || !purchaseIdRaw) {
      setMessage('Save error: ' + (rpcErr?.message || 'unknown'))
      setSaving(false)
      return
    }

    const purchaseId = Number(purchaseIdRaw)

    setMessage(
      `Saved purchase #${purchaseId}. Stock and cost updated for ${validRows.length} items.`
    )
    resetForm()
    await loadData()
    setSaving(false)
  }

  function resetForm() {
    setPickedSupplier({ id: null, label: '', isNew: false })
    setInvoiceNo('')
    setPurchaseDate(new Date().toISOString().slice(0, 10))
    setRows([emptyRow(1)])
    setNextRowId(2)
    setFreight('0')
    setCashPaid('0')
    setCashPaidTouched(false)
    setRowItemOptions({})
  }

  async function confirmDeletePurchase() {
    if (!confirmDelete) return
    setDeleting(true)
    const id = confirmDelete.purchase_id

    const { error } = await supabase.rpc('delete_purchase', { p_id: id })

    setDeleting(false)
    setConfirmDelete(null)

    if (error) {
      setMessage('Delete error: ' + error.message)
      return
    }
    setMessage('Deleted purchase #' + id + '. Stock reversed.')
    await loadData()
  }

  const supplierName = (id: number) =>
    suppliers.find((s) => s.party_id === id)?.party_name || '—'

  function itemLabel(it: Item): string {
    const parts = [
      it.sku,
      `stock ${it.current_stock}`,
      `cp ₹${Number(it.cost_price).toFixed(0)}`,
      it.quality && it.quality !== 'Normal' ? it.quality : null,
      it.variant || null,
    ].filter(Boolean)
    return parts.join(' · ')
  }

  function itemOptionsFor(rowId: number) {
    return (rowItemOptions[rowId] || []).map((it) => ({
      value: it.item_id,
      label: itemLabel(it),
    }))
  }
    return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-6 lg:p-8">
      <div className="max-w-6xl mx-auto">

        <div className="mb-6 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-800">
              Purchase Entry
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              Enter supplier invoices. Freight auto-distributed. Stock &amp; cost update automatically.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/imports/skipped"
              className="h-11 sm:h-10 px-4 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 flex items-center justify-center"
            >
              Skipped rows
            </Link>
            <button
              onClick={() => setShowImport(true)}
              disabled={importing}
              className="h-11 sm:h-10 px-4 text-sm font-medium text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 flex items-center justify-center gap-2 disabled:opacity-50 shadow-sm"
            >
              <Upload className="size-4" />
              {importing ? 'Importing...' : 'Import CSV'}
            </button>
          </div>
        </div>

        {/* MOBILE VIEW */}
        <div className="md:hidden space-y-4 mb-6">
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Supplier
              </label>
              <SmartCombobox
                options={supplierOptions}
                value={
                  pickedSupplier.id
                    ? String(pickedSupplier.id)
                    : pickedSupplier.isNew
                    ? `__new__${pickedSupplier.label}`
                    : null
                }
                onValueChange={(v: string, label: string, isNew: boolean) => {
                  const id = isNew ? null : Number(v)
                  setPickedSupplier({ id, label, isNew })
                  if (id) {
                    const party = suppliers.find((s) => s.party_id === id)
                    suggestInvoiceNo(id, label, party?.purchase_prefix)
                  }
                }}
                placeholder="Select or type supplier..."
                focusNextOnSelect={true}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Invoice No
              </label>
              <input
                type="text"
                value={invoiceNo}
                onChange={(e) => setInvoiceNo(e.target.value)}
                placeholder="e.g. 12345"
                className="w-full h-11 px-3 text-base border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Purchase Date
              </label>
              <input
                type="date"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                className="w-full h-11 px-3 text-base border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          <div className="space-y-3">
            {rows.map((row, idx) => {
              const pred = costPredictions.get(row.rowId)
              const isPending = !row.item_id && row.sku
              return (
                <div
                  key={row.rowId}
                  className={`bg-white border rounded-xl p-3 shadow-sm ${
                    isPending ? 'border-amber-300 bg-amber-50/30' : 'border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <div className="text-xs font-semibold text-slate-500">
                      Item #{idx + 1}
                      {isPending && (
                        <span className="ml-2 text-amber-700">
                          (new — will be created on save)
                        </span>
                      )}
                    </div>
                    <button
                      onClick={() => removeRow(row.rowId)}
                      className="p-1.5 text-red-500 hover:text-red-700 hover:bg-red-50 rounded"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                  <SmartCombobox
                    options={itemOptionsFor(row.rowId)}
                    value={row.item_id ? String(row.item_id) : null}
                    fallbackLabel={row.item_id && row.sku ? row.sku : null}
                    onValueChange={(v: string, label: string, isNew: boolean) => {
                      if (isNew) return
                      handleItemSelect(row.rowId, Number(v))
                    }}
                    onTabKey={() => handleItemTab(row, idx)}
                    onSearch={(q) => searchItems(row.rowId, q)}
                    placeholder={
                      isPending ? row.sku : 'Type 2+ letters to search SKU…'
                    }
                    allowCreate={false}
                    inputDataAttr={`row-${row.rowId}`}
                    focusNextOnSelect={true}
                    nextFieldSelector={`input[data-qty-row="qty-${row.rowId}"]`}
                    showReferenceLink={true}
                    onCreateNew={(text) => openNewItemDialog(row.rowId, text)}
                  />
                  <div className="grid grid-cols-2 gap-3 mt-3">
                    <div>
                      <label className="block text-xs text-slate-600 mb-1">
                        Qty
                      </label>
                      <input
                        data-qty-row={`qty-${row.rowId}`}
                        ref={(el) => {
                          qtyRefs.current[row.rowId] = el
                        }}
                        type="number"
                        value={row.quantity || ''}
                        onChange={(e) =>
                          updateRow(row.rowId, {
                            quantity: parseFloat(e.target.value) || 0,
                          })
                        }
                        className="w-full h-11 px-3 text-base text-right border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-600 mb-1">
                        Rate
                      </label>
                      <input
                        type="number"
                        value={row.rate || ''}
                        onChange={(e) =>
                          updateRow(row.rowId, {
                            rate: parseFloat(e.target.value) || 0,
                          })
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Tab') handleRateTab(row.rowId, idx, e)
                        }}
                        className="w-full h-11 px-3 text-base text-right border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between mt-3 pt-3 border-t border-slate-100">
                    <div className="text-xs text-slate-500">
                      {pred ? (
                        <span
                          className={
                            pred.change > 0.01
                              ? 'text-red-600'
                              : pred.change < -0.01
                              ? 'text-green-600'
                              : 'text-slate-500'
                          }
                        >
                          New cost: ₹{pred.new_cost.toFixed(2)}
                        </span>
                      ) : (
                        'Amount'
                      )}
                    </div>
                    <span className="text-base font-bold text-slate-800">
                      ₹ {row.amount.toFixed(2)}
                    </span>
                  </div>
                </div>
              )
            })}

            <button
              onClick={addRow}
              className="w-full h-12 text-sm font-medium text-blue-600 border-2 border-dashed border-blue-200 rounded-xl hover:bg-blue-50 flex items-center justify-center gap-1"
            >
              <Plus className="size-4" />
              Add Item
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-3">
            <div className="flex justify-between text-sm">
              <span className="text-slate-600">Subtotal</span>
              <span className="font-medium text-slate-800">
                ₹ {subtotal.toFixed(2)}
              </span>
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">
                Freight Charges
              </label>
              <input
                ref={freightInputRef}
                type="number"
                value={freight}
                onChange={(e) => setFreight(e.target.value)}
                className="w-full h-11 px-3 text-base text-right border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div className="flex justify-between text-base border-t border-slate-200 pt-2">
              <span className="font-semibold text-slate-800">Total</span>
              <span className="font-bold text-slate-900">
                ₹ {total.toFixed(2)}
              </span>
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">
                Cash Paid Today
              </label>
              <input
                type="number"
                value={cashPaid}
                onChange={(e) => {
                  setCashPaid(e.target.value)
                  setCashPaidTouched(true)
                }}
                className="w-full h-11 px-3 text-base text-right border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          <div className="flex gap-3">
            <button
              id="save-purchase-btn"
              onClick={savePurchase}
              disabled={saving}
              className="flex-1 h-12 text-sm font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-700 disabled:opacity-50 flex items-center justify-center gap-2 shadow-sm"
            >
              <Save className="size-4" />
              {saving ? 'Saving...' : 'Save Purchase'}
            </button>
            <button
              onClick={resetForm}
              className="h-12 px-4 text-sm text-slate-700 border border-slate-300 rounded-xl hover:bg-slate-50 flex items-center justify-center"
            >
              <X className="size-4" />
            </button>
          </div>

          {message && (
            <div className="text-sm text-slate-700 bg-white border border-slate-200 rounded-lg p-3">
              {message}
            </div>
          )}

          {isOwner && (
            <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200">
                <span className="text-sm font-semibold text-slate-700">
                  Recent Purchases ({recentPurchases.length})
                </span>
              </div>
              <div className="divide-y divide-slate-100">
                {recentPurchases.length === 0 ? (
                  <div className="px-4 py-6 text-center text-sm text-slate-400">
                    No purchases yet.
                  </div>
                ) : (
                  recentPurchases.map((p) => (
                    <div key={p.purchase_id} className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-800">
                            {supplierName(p.party_id)}
                          </div>
                          <div className="text-xs text-slate-500 mt-1">
                            #{p.purchase_id} · {p.purchase_date}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-bold text-slate-900">
                            ₹ {Number(p.total_amount).toFixed(2)}
                          </div>
                          <div className="text-xs text-slate-500 mt-1">
                            {recentLineCounts[p.purchase_id] ?? 0} lines
                          </div>
                        </div>
                      </div>
                      <div className="text-sm text-slate-600">
                        Invoice: {p.invoice_no || '—'}
                      </div>
                      <div className="flex items-center gap-4 border-t border-slate-100 pt-3">
                        <Link
                          href={`/purchases/${p.purchase_id}/edit`}
                          className="inline-flex items-center gap-1 text-sm font-medium text-blue-600 hover:text-blue-800"
                        >
                          <Pencil className="w-4 h-4" />
                          Edit
                        </Link>
                        <button
                          onClick={() => setConfirmDelete(p)}
                          className="inline-flex items-center gap-1 text-sm font-medium text-red-600 hover:text-red-800"
                        >
                          <Trash2 className="w-4 h-4" />
                          Delete
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* DESKTOP VIEW */}
        <div className="hidden md:block">
          <div className="bg-white border border-slate-200 rounded-xl p-6 mb-6 shadow-sm">

            <div className="grid grid-cols-3 gap-4 mb-6">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Supplier
                </label>
                <SmartCombobox
                  options={supplierOptions}
                  value={
                    pickedSupplier.id
                      ? String(pickedSupplier.id)
                      : pickedSupplier.isNew
                      ? `__new__${pickedSupplier.label}`
                      : null
                  }
                  onValueChange={(v: string, label: string, isNew: boolean) => {
                    const id = isNew ? null : Number(v)
                    setPickedSupplier({ id, label, isNew })
                    if (id) {
                      const party = suppliers.find((s) => s.party_id === id)
                      suggestInvoiceNo(id, label, party?.purchase_prefix)
                    }
                  }}
                  placeholder="Select or type supplier..."
                  focusNextOnSelect={true}
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Invoice No
                </label>
                <input
                  ref={invoiceInputRef}
                  type="text"
                  value={invoiceNo}
                  onChange={(e) => setInvoiceNo(e.target.value)}
                  placeholder="e.g. 12345"
                  className="w-full h-9 px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Purchase Date
                </label>
                <input
                  type="date"
                  value={purchaseDate}
                  onChange={(e) => setPurchaseDate(e.target.value)}
                  className="w-full h-9 px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <div className="border border-slate-200 rounded-lg">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-100">
                    <th className="w-10 border-b border-slate-200 px-2 py-2 text-left text-xs font-semibold text-slate-600">#</th>
                    <th className="border-b border-slate-200 px-2 py-2 text-left text-xs font-semibold text-slate-600">Item (SKU)</th>
                    <th className="w-20 border-b border-slate-200 px-2 py-2 text-right text-xs font-semibold text-slate-600">Qty</th>
                    <th className="w-24 border-b border-slate-200 px-2 py-2 text-right text-xs font-semibold text-slate-600">Rate</th>
                    <th className="w-28 border-b border-slate-200 px-2 py-2 text-right text-xs font-semibold text-slate-600">Amount</th>
                    <th className="w-32 border-b border-slate-200 px-2 py-2 text-right text-xs font-semibold text-slate-600">New Cost</th>
                    <th className="w-12 border-b border-slate-200 px-2 py-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, idx) => {
                    const isPending = !row.item_id && row.sku
                    return (
                      <tr
                        key={row.rowId}
                        className={`border-b border-slate-100 ${
                          isPending ? 'bg-amber-50/40' : ''
                        }`}
                      >
                        <td className="px-2 py-1 text-center text-slate-500 text-xs">
                          {idx + 1}
                        </td>
                        <td className="px-2 py-1">
                          <SmartCombobox
                            options={itemOptionsFor(row.rowId)}
                            value={row.item_id ? String(row.item_id) : null}
                            fallbackLabel={row.item_id && row.sku ? row.sku : null}
                            onValueChange={(
                              v: string,
                              label: string,
                              isNew: boolean
                            ) => {
                              if (isNew) return
                              handleItemSelect(row.rowId, Number(v))
                            }}
                            onTabKey={() => handleItemTab(row, idx)}
                            onSearch={(q) => searchItems(row.rowId, q)}
                            placeholder={
                              isPending
                                ? `${row.sku} (new)`
                                : 'Type 2+ letters to search SKU…'
                            }
                            allowCreate={false}
                            inputDataAttr={`row-${row.rowId}`}
                            focusNextOnSelect={true}
                            nextFieldSelector={`input[data-qty-row="qty-${row.rowId}"]`}
                            inputRef={getItemRef(row.rowId)}
                            showReferenceLink={true}
                            onCreateNew={(text) => openNewItemDialog(row.rowId, text)}
                          />
                        </td>
                        <td className="px-2 py-1">
                          <input
                            data-qty-row={`qty-${row.rowId}`}
                            ref={(el) => {
                              qtyRefs.current[row.rowId] = el
                            }}
                            type="number"
                            value={row.quantity || ''}
                            onChange={(e) =>
                              updateRow(row.rowId, {
                                quantity: parseFloat(e.target.value) || 0,
                              })
                            }
                            className="w-full h-8 px-2 text-sm text-right border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </td>
                        <td className="px-2 py-1">
                          <input
                            type="number"
                            value={row.rate || ''}
                            onChange={(e) =>
                              updateRow(row.rowId, {
                                rate: parseFloat(e.target.value) || 0,
                              })
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Tab')
                                handleRateTab(row.rowId, idx, e)
                            }}
                            className="w-full h-8 px-2 text-sm text-right border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </td>
                        <td className="px-2 py-1 text-right font-medium text-slate-800">
                          ₹ {row.amount.toFixed(2)}
                        </td>
                        <td className="px-2 py-1 text-right text-xs">
                          {(() => {
                            const pred = costPredictions.get(row.rowId)
                            if (!pred)
                              return <span className="text-slate-300">—</span>
                            const up = pred.change > 0.01
                            const down = pred.change < -0.01
                            return (
                              <div className="flex flex-col items-end leading-tight">
                                <span className="font-medium text-slate-800">
                                  ₹ {pred.new_cost.toFixed(2)}
                                </span>
                                <span
                                  className={`text-[10px] ${
                                    up
                                      ? 'text-red-600'
                                      : down
                                      ? 'text-green-600'
                                      : 'text-slate-400'
                                  }`}
                                >
                                  {up ? '▲' : down ? '▼' : '—'}{' '}
                                  {Math.abs(pred.change).toFixed(2)}
                                </span>
                              </div>
                            )
                          })()}
                        </td>
                        <td className="px-2 py-1 text-center">
                          <button
                            onClick={() => removeRow(row.rowId)}
                            className="text-red-500 hover:text-red-700"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>

              <button
                onClick={addRow}
                className="w-full px-3 py-2 text-sm text-blue-600 hover:bg-blue-50 flex items-center justify-center gap-1 border-t border-slate-200"
              >
                <Plus className="size-4" />
                Add Row
              </button>
            </div>

            <div className="mt-6 grid grid-cols-2 gap-6">
              <div></div>
              <div className="space-y-3">
                <div className="flex justify-between text-sm">
                  <span className="text-slate-600">Subtotal:</span>
                  <span className="font-medium text-slate-800">
                    ₹ {subtotal.toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between items-center text-sm gap-4">
                  <span className="text-slate-600">Freight Charges:</span>
                  <input
                    ref={freightInputRef}
                    type="number"
                    value={freight}
                    onChange={(e) => setFreight(e.target.value)}
                    className="w-40 h-8 px-2 text-sm text-right border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="flex justify-between text-base border-t border-slate-300 pt-2">
                  <span className="font-semibold text-slate-800">Total:</span>
                  <span className="font-bold text-slate-900">
                    ₹ {total.toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between items-center text-sm gap-4">
                  <span className="text-slate-600">Cash Paid Today:</span>
                  <input
                    type="number"
                    value={cashPaid}
                    onChange={(e) => {
                      setCashPaid(e.target.value)
                      setCashPaidTouched(true)
                    }}
                    className="w-40 h-8 px-2 text-sm text-right border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>
            </div>

            {(() => {
              const changed = Array.from(costPredictions.values()).filter(
                (p) => Math.abs(p.change) > 0.01
              )
              if (changed.length === 0) return null
              const increases = changed.filter((p) => p.change > 0).length
              const decreases = changed.filter((p) => p.change < 0).length
              return (
                <div className="mt-4 text-xs text-slate-700 bg-blue-50 border border-blue-200 rounded px-3 py-2">
                  <strong>Cost price preview:</strong>{' '}
                  {increases > 0 && (
                    <span className="text-red-600 font-medium">
                      {increases} item{increases > 1 ? 's' : ''} will increase
                    </span>
                  )}
                  {increases > 0 && decreases > 0 && <span>, </span>}
                  {decreases > 0 && (
                    <span className="text-green-600 font-medium">
                      {decreases} item{decreases > 1 ? 's' : ''} will decrease
                    </span>
                  )}
                </div>
              )
            })()}

            {(() => {
              const pendingCount = rows.filter((r) => !r.item_id && r.sku).length
              if (pendingCount === 0) return null
              return (
                <div className="mt-4 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2">
                  <strong>{pendingCount}</strong> new item{pendingCount === 1 ? '' : 's'} will
                  be created when you click Save Purchase. Nothing is saved until then.
                </div>
              )
            })()}

            <div className="flex items-center gap-3 mt-6 pt-4 border-t border-slate-200">
              <button
                id="save-purchase-btn"
                onClick={savePurchase}
                disabled={saving}
                className="h-10 px-6 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 flex items-center gap-2"
              >
                <Save className="size-4" />
                {saving ? 'Saving...' : 'Save Purchase'}
              </button>
              <button
                onClick={resetForm}
                className="h-10 px-4 text-sm text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 flex items-center gap-2"
              >
                <X className="size-4" />
                Clear
              </button>
              {message && <div className="text-sm text-slate-700">{message}</div>}
            </div>
          </div>

          {isOwner && (
          <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200">
              <span className="text-sm font-semibold text-slate-700">
                Recent Purchases ({recentPurchases.length})
              </span>
            </div>
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="bg-slate-100">
                  <th className="w-16 border-b border-slate-200 px-3 py-2 text-left text-xs font-semibold text-slate-600">ID</th>
                  <th className="w-28 border-b border-slate-200 px-3 py-2 text-left text-xs font-semibold text-slate-600">Date</th>
                  <th className="border-b border-slate-200 px-3 py-2 text-left text-xs font-semibold text-slate-600">Supplier</th>
                  <th className="w-28 border-b border-slate-200 px-3 py-2 text-left text-xs font-semibold text-slate-600">Invoice</th>
                  <th className="w-20 border-b border-slate-200 px-3 py-2 text-right text-xs font-semibold text-slate-600">Lines</th>
                  <th className="w-28 border-b border-slate-200 px-3 py-2 text-right text-xs font-semibold text-slate-600">Total</th>
                  <th className="w-32 border-b border-slate-200 px-3 py-2 text-center text-xs font-semibold text-slate-600">Actions</th>
                </tr>
              </thead>
              <tbody>
                {recentPurchases.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-6 text-center text-sm text-slate-400">
                      No purchases yet.
                    </td>
                  </tr>
                ) : (
                  recentPurchases.map((p) => (
                    <tr key={p.purchase_id} className="hover:bg-slate-50">
                      <td className="border-b border-slate-100 px-3 py-2 text-slate-600">{p.purchase_id}</td>
                      <td className="border-b border-slate-100 px-3 py-2 text-slate-800">{p.purchase_date}</td>
                      <td className="border-b border-slate-100 px-3 py-2 text-slate-800">{supplierName(p.party_id)}</td>
                      <td className="border-b border-slate-100 px-3 py-2 text-slate-800">{p.invoice_no || '—'}</td>
                      <td className="border-b border-slate-100 px-3 py-2 text-right text-slate-600">{recentLineCounts[p.purchase_id] ?? 0}</td>
                      <td className="border-b border-slate-100 px-3 py-2 text-right font-medium text-slate-800">
                        ₹ {Number(p.total_amount).toFixed(2)}
                      </td>
                      <td className="border-b border-slate-100 px-3 py-2 text-center">
                        <div className="flex items-center justify-center gap-2">
                          <Link
                            href={`/purchases/${p.purchase_id}/edit`}
                            className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-800"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            Edit
                          </Link>
                          <button
                            onClick={() => setConfirmDelete(p)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-800"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          )}

        </div>
      </div>

 <ImportCSVDialog
  open={showImport}
  onClose={() => setShowImport(false)}
  onStaged={(sessionId) => {
    setShowImport(false)
    const qs = new URLSearchParams({
      party: String(pickedSupplier.id || ''),
      invoice: invoiceNo.trim(),
      date: purchaseDate,
      freight: String(Number(freight) || 0),
      cash: String(Number(cashPaid) || 0),
    }).toString()
    window.location.href = `/imports/staging/${sessionId}?${qs}`
  }}
/>
      <NewItemDialog
        open={showNewItem}
        onClose={() => {
          setShowNewItem(false)
          setNewItemRowId(null)
          setNewItemInitialText('')
        }}
        initialText={newItemInitialText}
        onCreated={handleNewItemCreated}
      />

      {isOwner && confirmDelete && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-md p-6">
            <div className="flex items-start gap-3 mb-4">
              <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5 text-red-600" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Delete purchase #{confirmDelete.purchase_id}?
                </h2>
                <p className="text-sm text-slate-500 mt-1">
                  This cannot be undone.
                </p>
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 mb-4 space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">Supplier</span>
                <span className="font-medium text-slate-800">
                  {supplierName(confirmDelete.party_id)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Invoice</span>
                <span className="font-medium text-slate-800">
                  {confirmDelete.invoice_no || '—'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Date</span>
                <span className="font-medium text-slate-800">
                  {confirmDelete.purchase_date}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Lines</span>
                <span className="font-medium text-slate-800">
                  {recentLineCounts[confirmDelete.purchase_id] ?? 0}
                </span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-1.5">
                <span className="text-slate-500">Total</span>
                <span className="font-bold text-slate-900">
                  ₹ {Number(confirmDelete.total_amount).toFixed(2)}
                </span>
              </div>
            </div>

            <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 mb-4">
              <strong>Stock reversal:</strong> {recentLineCounts[confirmDelete.purchase_id] ?? 0} line
              {(recentLineCounts[confirmDelete.purchase_id] ?? 0) === 1 ? '' : 's'} will be removed and
              item stock reduced by the purchased quantities.
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => setConfirmDelete(null)}
                disabled={deleting}
                className="flex-1 h-10 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                onClick={confirmDeletePurchase}
                disabled={deleting}
                className="flex-1 h-10 text-sm font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50"
              >
                {deleting ? 'Deleting...' : 'Delete purchase'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}