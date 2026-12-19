import {memo,useEffect,useRef} from 'react'

// 六层起伏的白色曲面，各层的波峰、曲率和传播速度相互独立。
export const Waves=memo(function Waves({still}:{still:boolean}){
  const ref=useRef<HTMLCanvasElement>(null)
  useEffect(()=>{
    const canvas=ref.current!,ctx=canvas.getContext('2d',{alpha:false})
    if(!ctx)return
    let frame=0,last=-100
    function paint(time:number){
      if(!still)frame=requestAnimationFrame(paint)
      if(time-last<33||document.hidden&&!still)return
      last=time
      const width=canvas.clientWidth,height=canvas.clientHeight
      if(!width||!height)return
      const scale=Math.min(devicePixelRatio,1.5,1920/width)
      if(canvas.width!==Math.round(width*scale)||canvas.height!==Math.round(height*scale)){
        canvas.width=Math.round(width*scale);canvas.height=Math.round(height*scale)
        ctx!.setTransform(scale,0,0,scale,0,0)
      }
      const c=ctx!,t=time/1000
      c.fillStyle='#fff';c.fillRect(0,0,width,height)
      for(let i=0;i<6;i++){
        const phase=i*1.18+t*(.31+.024*i)*(i%2?-1:1)
        const mid=.66+i*.054
        const path=new Path2D()
        const point=(u:number)=>height*(mid+.068*Math.sin(5*u+phase)+.054*Math.cos(8*u-phase*.54+i*.7)
          +.022*Math.cos(11*u+i+t*.38)-.17*Math.pow(2*u-1,2))
        path.moveTo(-4,height+4)
        for(let x=-4;x<=width+6;x+=4)path.lineTo(x,point(x/width))
        path.lineTo(width+5,height+4);path.closePath()
        const g=c.createLinearGradient(0,0,width,height*.12)
        const shine=.48+.22*Math.sin(phase*.68)
        g.addColorStop(0,'#f7faff');g.addColorStop(shine,'#fff');g.addColorStop(1,i%2?'#edf3fb':'#fafcff')
        c.fillStyle=g;c.shadowColor='rgba(69,105,159,'+(.105+i*.012)+')'
        c.shadowBlur=height*scale*(.06-i*.005);c.shadowOffsetY=-height*scale*.01
        c.fill(path)
        c.shadowColor='transparent';c.strokeStyle='rgba(255,255,255,.94)';c.lineWidth=1.6;c.stroke(path)
      }
    }
    const reset=()=>{last=-100;paint(0)}
    paint(0)
    if(still)window.addEventListener('resize',reset)
    return ()=>{cancelAnimationFrame(frame);window.removeEventListener('resize',reset)}
  },[still])
  return <canvas className="setup-waves" ref={ref} aria-hidden="true"/>
})
