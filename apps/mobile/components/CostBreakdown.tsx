import React from "react";
import {Text,View} from "react-native";
import {useThemedStyles,type StyleTheme} from "../lib/use-themed-styles";

type Costs = {labour:number; materials:number; charged:number; net:number; margin:number; percent:number; format:(cents:number)=>string};
export function CostBreakdown({labour,materials,charged,net,margin,percent,format}:Costs){
 const s=useThemedStyles(styles);
 const parts:[string,number,string][]=[["Labour",labour,"#7baef5"],["Materials",materials,"#efb768"],["Margin",margin,margin<0?"#ef7660":"#35bd99"]];
 return <View style={s.panel}>
   <Text style={s.caption}>MARGIN EX GST</Text>
   <View style={s.row}><Text style={[s.total,margin<0&&s.loss]}>{format(margin)}</Text><Text style={s.label}>{net>0?percent.toFixed(1)+"%":"—"}</Text></View>
   {net>0&&margin>=0&&<View style={s.bar}>{parts.map(([name,value,color])=>value>0?<View key={name} style={{backgroundColor:color,flex:value}}/>:null)}</View>}
   {parts.slice(0,2).map(([name,value,color])=><View key={name} style={s.row}><Text style={s.label}><Text style={{color}}>●  </Text>{name}</Text><Text style={s.amount}>{format(value)}</Text></View>)}
   <View style={s.row}><Text style={s.label}>Charged ex GST</Text><Text style={s.amount}>{format(net)}</Text></View>
   <View style={s.row}><Text style={s.label}>Charged incl GST</Text><Text style={s.amount}>{format(charged)}</Text></View>
 </View>
}
function styles({tokens}:StyleTheme){
 return {
  panel:{backgroundColor:tokens.surface,borderWidth:1,borderColor:tokens.border,borderRadius:18,padding:16,gap:12,marginVertical:10},
  row:{flexDirection:"row" as const,alignItems:"center" as const,justifyContent:"space-between" as const,flexWrap:"wrap" as const,gap:6},
  bar:{height:9,borderRadius:6,overflow:"hidden" as const,flexDirection:"row" as const},
  total:{fontSize:27,fontWeight:"800" as const,color:tokens.accent},
  loss:{color:tokens.danger},
  caption:{fontSize:12,fontWeight:"700" as const,color:tokens.textMuted,letterSpacing:1},
  label:{fontSize:15,color:tokens.textMuted},
  amount:{fontSize:16,fontWeight:"700" as const,color:tokens.textPrimary}
 }
}
