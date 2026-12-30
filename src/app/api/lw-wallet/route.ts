import { createClient } from '@/lib/supabase/server'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { evmClient } from '@/lib/evm/client'
import { heldTokenIds, storedTokenIds } from '@/lib/evm/held'
import { isPortalContract, PORTAL_TAB_NAME } from '@/lib/portals/config'
import { portalsHeldBy } from '@/lib/portals/held'

export async function POST(request: Request) {
  // Verify user is authenticated
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  const body = await request.json()
  const walletAddresses = body.addresses as string[]
  if (!walletAddresses || walletAddresses.length === 0) {
    return NextResponse.json({ contracts: [], nfts: {} })
  }

  const serviceDb = createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  )

  // Get all LW contracts
  const { data: allContracts } = await serviceDb
    .from('lw_nft_contracts')
    .select('id, chain, contract_address, collection_name, symbol, token_type, icon_url, nft_count')
    .order('collection_name')

  if (!allContracts) return NextResponse.json({ contracts: [], nfts: {} })

  // Test-network Portals show only to the people testing them.
  const { data: profile } = await serviceDb.from('profiles').select('role').eq('id', user.id).single()
  const test = profile?.role === 'superadmin'

  const owned: Record<number, unknown[]> = {}

  // Checked side by side; the results keep the order of allContracts.
  const checked = await Promise.all(allContracts.map(async (contract) => {
    if (isPortalContract(contract.chain, contract.contract_address)) {
      try {
        const portals = await portalsHeldBy(walletAddresses, contract.id, { test })
        if (portals.length === 0) return null
        owned[contract.id] = portals
        return { ...contract, collection_name: PORTAL_TAB_NAME }
      } catch (e) {
        console.error('portal owners failed:', (e as Error).message)
        return null
      }
    }

    let ownedTokenIds: string[] = []
    if (evmClient(contract.chain)) {
      try {
        ownedTokenIds = await heldTokenIds(contract.chain, contract.contract_address, walletAddresses, () => storedTokenIds(serviceDb, contract.id))
      } catch (e) {
        console.error(`${contract.collection_name} owners failed:`, (e as Error).message)
      }
    } else {
      // Fallback: match owner field in cache
      const lowerAddresses = walletAddresses.map(a => a.toLowerCase())
      const { data: ownerMatches } = await serviceDb
        .from('lw_nft_data')
        .select('token_id')
        .eq('contract_id', contract.id)
        .in('owner', lowerAddresses)
      if (ownerMatches) ownedTokenIds = ownerMatches.map(m => m.token_id)
    }

    if (ownedTokenIds.length === 0) return null

    // Fetch full data for owned tokens
    const tokenIdArray = [...new Set(ownedTokenIds)]
    const allNfts: unknown[] = []
    for (let i = 0; i < tokenIdArray.length; i += 50) {
      const batch = tokenIdArray.slice(i, i + 50)
      const { data: nfts } = await serviceDb
        .from('lw_nft_data')
        .select('id, contract_id, token_id, name, description, image_url, animation_url, attributes, owner')
        .eq('contract_id', contract.id)
        .in('token_id', batch)
      if (nfts) allNfts.push(...nfts)
    }

    if (allNfts.length === 0) return null
    owned[contract.id] = allNfts
    return contract
  }))
  const contractsWithNfts = checked.filter(Boolean)

  return NextResponse.json({ contracts: contractsWithNfts, nfts: owned })
}
