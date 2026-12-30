import { Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from '@/components/layout/AppShell'
import Home from '@/pages/Home'
import Explorer from '@/pages/Explorer'
import WalletPage from '@/pages/WalletPage'
import Dashboard from '@/pages/Dashboard'
import ComingSoon from '@/pages/ComingSoon'

export default function App() {
  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/explorer" element={<Explorer />} />
        <Route path="/wallet/:address" element={<WalletPage />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route
          path="/defi"
          element={
            <ComingSoon
              title="DeFi analytics"
              phase="Phase 2"
              summary="Lending, borrowing, liquidity positions and swap history for a wallet."
              requirements={[
                'A list of protocols verified to be live on Arc Testnet, with confirmed contract addresses.',
                'Position data that can be read onchain per protocol. No positions are shown until a protocol is verified.',
              ]}
            />
          }
        />
        <Route
          path="/nfts"
          element={
            <ComingSoon
              title="NFT holdings"
              phase="Phase 2"
              summary="Collections and items a wallet holds."
              requirements={[
                'The explorer NFT index is reachable, but nothing is displayed until holdings can be verified against real wallets.',
                'Collection metadata and images need a safe, sandboxed rendering path.',
              ]}
            />
          }
        />
        <Route
          path="/profile"
          element={
            <ComingSoon
              title="Onchain identity"
              phase="Phase 3"
              summary="A shared registry for profiles, milestones and badges earned from verifiable activity."
              requirements={[
                'A reviewed Registry contract design (one shared contract for all users).',
                'Your explicit approval before anything is deployed. ArcBank will not deploy a contract on its own.',
                'Every registration is a write transaction you approve in your wallet after seeing the details.',
              ]}
            />
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AppShell>
  )
}
