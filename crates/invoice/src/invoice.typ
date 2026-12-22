#set page(width: 210mm, height: 140mm, margin: 0mm)
#set text(font: "Noto Serif CJK SC", lang:"zh", size: 9pt)
#let r=json("rows.json").map(a => a.at(1))
#let ink=rgb("#8b332b")
#let rule=0.48pt+ink
#let at(x,y,body,sz:9pt,c:ink)=place(top+left,dx:x*1mm,dy:y*1mm,text(size:sz,fill:c,body))
#let val(x,y,s,sz:9pt)=at(x,y,s,sz:sz,c:black)
#let h(y,x:6,w:198)=place(top+left,dx:x*1mm,dy:y*1mm,line(length:w*1mm,stroke:rule))
#let v(x,y,l)=place(top+left,dx:x*1mm,dy:y*1mm,line(end:(0pt,l*1mm),stroke:rule))
#let vertical(x,y,s)=for (i,ch) in s.clusters().enumerate(){at(x,y+i*4.05,ch,sz:8pt)}
#place(top+left,dx:7mm,dy:4mm,rect(width:19mm,height:19mm,stroke:rule))
#at(9,9,"测试占位",sz:10pt)
#at(10,15,"无查验码",sz:8pt)
#place(top+center,dy:7mm,text(size:16pt,fill:ink,weight:"bold",r.at(7)))
#h(16,x:69,w:72)
#h(17,x:69,w:72)
#at(150,7,"发票号码：",sz:8pt)
#val(165,7,r.at(0),sz:8pt)
#at(150,16,"开票日期：",sz:8pt)
#val(165,16,r.at(1),sz:8pt)
#for y in (26,48,94,104,125){h(y)}
#for x in (6,204){v(x,26,99)}
#for x in (12,105,111){v(x,26,22)}
#vertical(7.5,27.5,"购买方信息")
#vertical(106.5,27.5,"销售方信息")
#for (i,x) in (14,113).enumerate(){
  at(x,31,"名称：")
  val(x+11,31,r.at(8+2*i))
  at(x,40,"统一社会信用代码/纳税人识别号：",sz:8pt)
  val(x+46,40,r.at(9+2*i),sz:8pt)
}
#for (x,s) in ((18,"项目名称"),(57,"规格型号"),(79,"单位"),(94,"数量"),(111,"单价"),(135,"金额"),(154,"税率/征收率"),(187,"税额")){
  at(x,51,s,sz:8.5pt)
}
#for (x,i) in ((8,12),(58,13),(80,14),(96,15),(108,3),(132,3),(160,4),(184,5)){
  val(x,59,r.at(i),sz:8.5pt)
}
#place(top+center,dy:73mm,text(size:18pt,weight:"bold",fill:rgb("#e7c3bc"))[测试样票　不可报销])
#at(22,88,"合　　　计")
#val(128,88,"¥"+r.at(3))
#val(181,88,"¥"+r.at(5))
#v(56,94,10)
#at(19,97,"价税合计（大写）")
#val(61,97,r.at(16))
#at(141,97,"（小写）")
#val(157,97,"¥"+r.at(6))
#v(12,104,21)
#vertical(7.5,110,"备注")
#val(15,109,"合成业务数据，仅供检索评测。币种："+r.at(2))
#val(15,116,"内部编号："+r.at(17)+"　所有主体及号码均为虚构。",sz:8pt)
#at(22,130,"开票人：")
#val(36,130,"测试员")
