import { useParams } from 'react-router-dom'
import { isAddress } from 'viem'
import { SearchBar } from '@/components/SearchBar'
import { WalletView } from '@/components/wallet/WalletView'
import { Notice } from '@/components/ui/primitives'

export default function WalletPage() {
  const { address } = useParams()
  const valid = Boolean(address && isAddress(address))

  return (
    <div className="space-y-8">
      <div className="max-w-xl">
        <SearchBar size="md" />
      </div>
      {valid && address ? (
        <WalletView key={address.toLowerCase()} address={address} />
      ) : (
        <Notice tone="error" title="Invalid address">
          That is not a valid wallet address. Use a 42-character address starting with 0x.
        </Notice>
      )}
    </div>
  )
}
