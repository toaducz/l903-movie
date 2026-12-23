'use client'

import { useParams } from 'next/navigation'
import InviteLanding from '@/component/watch-party/invite-landing'

// /invite/[token] — nhận lời mời vào phòng "Xem chung"
export default function InvitePage() {
  const { token } = useParams<{ token: string }>()
  return <InviteLanding token={token ?? ''} />
}
