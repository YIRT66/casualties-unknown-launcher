import { memo, useEffect, useRef } from 'react'


export const Cavern = memo(function Cavern({ animated }: { animated: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (!animated) return
    const canvas = ref.current!
    const ctx = canvas.getContext('2d')!
    let frame = 0, last = 0
    const particles = Array.from({ length: 75 }, () => ({
      x: Math.random(), y: Math.random(), speed: 0.004 + Math.random() * 0.014,
      phase: Math.random() * 6.28, size: Math.random() < 0.88 ? 2 : 3
    }))
    function draw(ms: number) {
      frame = requestAnimationFrame(draw)
      if (ms - last < 33) return
      last = ms
      if (canvas.width !== innerWidth || canvas.height !== innerHeight) {
        canvas.width = innerWidth
        canvas.height = innerHeight
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      const time = ms / 1000
      for (const p of particles) {
        const x = Math.floor((p.x + 0.015 * Math.sin(time * 0.4 + p.phase)) * canvas.width)
        const y = Math.floor(((1 + p.y - (time * p.speed) % 1) % 1) * canvas.height)
        const opacity = (0.45 + 0.4 * Math.sin(p.phase + time * 1.3)) * (p.x < 0.37 ? 0.33 : 0.9)
        ctx.fillStyle = p.x > 0.78 && p.y < 0.65 ? '#ffd28e' : '#e5f692'
        ctx.globalAlpha = opacity * 0.2
        ctx.fillRect(x - 2, y - 2, p.size + 4, p.size + 4)
        ctx.globalAlpha = opacity
        ctx.fillRect(x, y, p.size, p.size)
      }
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [animated])
  return <div className="cavern" aria-hidden="true">
    <div className="art"/>
    <div className="shade" />
    <canvas ref={ref} hidden={!animated}/>
  </div>
})
