import { useState } from 'react'
import { Scissors } from 'lucide-react'

export const SHOP_NAME = 'Barbearia Sevilha'

// The barbershop's oval emblem. Uses the logo the barber uploaded in Config;
// falls back to a styled oval badge until one is set (or if it fails to load).
export default function ShopLogo({ url, className = 'w-10 h-12' }) {
  const [failed, setFailed] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const showImg = url && !failed

  return (
    <div className={`relative shrink-0 rounded-[50%] bg-white overflow-hidden flex items-center justify-center ring-1 ring-primary/40 ${className}`}>
      {showImg ? (
        <>
          {!loaded && <div className="absolute inset-0 bg-white animate-pulse" />}
          <img
            src={url}
            alt={SHOP_NAME}
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
            className="w-full h-full object-contain"
          />
        </>
      ) : (
        <div className="w-[82%] h-[82%] rounded-[50%] border-2 border-[#1f2430] flex items-center justify-center">
          <Scissors className="w-1/2 h-1/2 text-[#1f2430]" />
        </div>
      )}
    </div>
  )
}
