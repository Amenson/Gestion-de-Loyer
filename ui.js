import React from 'react';
import {View,Text,TextInput,Pressable,ScrollView,Image,useWindowDimensions} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import {FontAwesome5} from '@expo/vector-icons';
import {SafeAreaView} from 'react-native-safe-area-context';
import {useStore} from './store';
export const c={bg:'#F7F9FC',ink:'#182230',green:'#2563EB',lime:'#EFF6FF',coral:'#D92D20',card:'#FFFFFF',mute:'#667085',line:'#E4E7EC'};
export const S={ok:{bg:'#ECFDF3',fg:'#027A48',t:'Payé'},a:{bg:'#FFFAEB',fg:'#B54708',t:'Partiel'},r:{bg:'#FEF3F2',fg:'#B42318',t:'En retard'},w:{bg:'#F2F4F7',fg:'#475467',t:'À venir'}};
export const fmt=n=>String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g,' ')+' FCFA';
export const Card=({style,...p})=><View style={[{backgroundColor:c.card,borderWidth:1,borderColor:c.line,borderRadius:18,padding:18,shadowColor:'#101828',shadowOffset:{width:0,height:2},shadowOpacity:0.04,shadowRadius:8,elevation:1},style]} {...p}/>;
export const Btn=({t,onPress,kind='ink',small,style})=>{
  const variants={
    ink:{bg:c.green,fg:c.card,border:c.green},
    lime:{bg:c.lime,fg:c.green,border:'#DCE8FF'},
    line:{bg:c.card,fg:c.ink,border:c.line},
    coral:{bg:c.coral,fg:c.card,border:c.coral},
  };
  const variant=variants[kind]||variants.ink;
  return <Pressable accessibilityRole="button" onPress={onPress} style={({pressed})=>[{backgroundColor:variant.bg,borderWidth:1,borderColor:variant.border,borderRadius:12,paddingVertical:small?9:13,paddingHorizontal:small?13:18,alignItems:'center',justifyContent:'center',opacity:pressed?0.78:1},style]}>
    <Text style={{color:variant.fg,fontWeight:'700',fontSize:small?13:15}}>{t}</Text></Pressable>;
};
export const Chip=({s})=>{const x=S[s];return <View style={{backgroundColor:x.bg,borderRadius:99,paddingHorizontal:10,paddingVertical:5}}><Text style={{color:x.fg,fontSize:12,fontWeight:'700'}}>{x.t}</Text></View>};
export const Tag=({t,on,onPress})=><Pressable accessibilityRole="button" onPress={onPress} style={{borderWidth:1,borderColor:on?c.green:c.line,backgroundColor:on?c.lime:c.card,borderRadius:99,paddingHorizontal:14,paddingVertical:9,marginRight:8,marginBottom:8}}><Text style={{color:on?c.green:c.ink,fontWeight:'700',fontSize:13}}>{t}</Text></Pressable>;
export const Field=({label,...p})=><View style={{marginBottom:12}}>{label?<Text style={{fontWeight:'600',color:c.ink,fontSize:14,marginBottom:6}}>{label}</Text>:null}<TextInput placeholderTextColor={c.mute} selectionColor={c.green} {...p} style={{borderWidth:1,borderColor:c.line,borderRadius:12,paddingHorizontal:14,paddingVertical:12,minHeight:46,fontSize:15,color:c.ink,backgroundColor:c.card}}/></View>;
export const Row=({a,b,right,onPress})=><Pressable onPress={onPress} style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingVertical:12,gap:10}}><View style={{flex:1}}><Text style={{fontWeight:'700',fontSize:15,color:c.ink}}>{a}</Text>{b?<Text style={{color:c.mute,marginTop:3,fontSize:13}} numberOfLines={1}>{b}</Text>:null}</View>{right}</Pressable>;
export const BrandMark=({size=48})=><View accessibilityLabel="Logo AHOE, maison" style={{width:size,height:size,borderRadius:size*0.28,backgroundColor:c.green,alignItems:'center',justifyContent:'center',overflow:'hidden'}}>
  <View style={{position:'absolute',top:size*0.13,left:size*0.2,width:0,height:0,borderLeftWidth:size*0.3,borderRightWidth:size*0.3,borderBottomWidth:size*0.29,borderLeftColor:'transparent',borderRightColor:'transparent',borderBottomColor:c.card}}/>
  <View style={{position:'absolute',top:size*0.4,left:size*0.25,width:size*0.5,height:size*0.43,backgroundColor:c.card,borderRadius:size*0.04}}/>
  <View style={{position:'absolute',top:size*0.53,left:size*0.33,width:size*0.12,height:size*0.12,backgroundColor:'#BFDBFE',borderRadius:size*0.025}}/>
  <View style={{position:'absolute',top:size*0.64,left:size*0.49,width:size*0.15,height:size*0.19,backgroundColor:'#1D4ED8',borderTopLeftRadius:size*0.03,borderTopRightRadius:size*0.03}}/>
</View>;
export const BrandLockup=({size=42})=><View style={{flexDirection:'row',alignItems:'center',gap:12}}>
  <BrandMark size={size}/>
  <View><Text style={{color:c.ink,fontSize:21,fontWeight:'900',letterSpacing:1}}>AHOE</Text><Text style={{color:c.mute,fontSize:9,fontWeight:'700',letterSpacing:1.5,marginTop:2}}>GESTION LOCATIVE</Text></View>
</View>;
export const Page=({title,sub,right,nav,brand=false,children,scroll=true})=>{
  const {s}=useStore();
  const screenNavigation=useNavigation();
  const navigation=nav||screenNavigation;
  const {width}=useWindowDimensions();
  const navigationState=navigation.getState?.();
  const showBack=Boolean(nav)||navigationState?.type==='stack';
  const showProBar=Boolean(s.profile&&!s.isAdmin);
  const goBack=()=>{
    if(navigation.canGoBack?.()){
      navigation.goBack();
      return;
    }
    const routeNames=navigation.getState?.().routeNames||[];
    if(routeNames.includes('Tabs')) navigation.navigate('Tabs');
    else if(routeNames.includes('Login')) navigation.navigate('Login');
  };
  const contentStyle={width:'100%',maxWidth:1080,alignSelf:'center',paddingHorizontal:20,paddingTop:12,paddingBottom:28,gap:16};
  return <SafeAreaView style={{flex:1,backgroundColor:c.bg}}>
    {showProBar?<View style={{width:'100%',maxWidth:1080,alignSelf:'center',paddingHorizontal:20,paddingVertical:10,borderBottomWidth:1,borderBottomColor:c.line,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:10}}>
      <View style={{flex:1,minWidth:0,flexDirection:'row',alignItems:'center',gap:9}}>
        {s.appSettings?.logo_url?<Image source={{uri:s.appSettings.logo_url}} style={{width:36,height:36,borderRadius:10,backgroundColor:c.card}} resizeMode="contain"/>:<BrandMark size={36}/>}
        <View style={{flex:1,minWidth:0}}>
          <Text numberOfLines={1} style={{color:c.ink,fontSize:width<360?15:17,fontWeight:'900'}}>{s.appSettings?.site_name||'AHOE'}</Text>
          {width>=360?<Text numberOfLines={1} style={{color:c.mute,fontSize:9,fontWeight:'700',letterSpacing:1}}>{s.isOwner?'ESPACE PROPRIÉTAIRE':'ESPACE LOCATAIRE'}</Text>:null}
        </View>
      </View>
      <View style={{flexDirection:'row',alignItems:'center',gap:6}}>
        <Pressable accessibilityRole="button" accessibilityLabel="À propos de l’application" onPress={()=>navigation.navigate('About')} style={({pressed})=>[{alignItems:'center',justifyContent:'center',paddingHorizontal:8,paddingVertical:6,borderRadius:10,backgroundColor:pressed?c.lime:'transparent'}]}>
          <FontAwesome5 name="info-circle" size={17} color={c.green}/>
          {width>=390?<Text style={{color:c.ink,fontSize:10,fontWeight:'700',marginTop:3}}>À propos</Text>:null}
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Mon profil" onPress={()=>navigation.navigate('Profile')} style={({pressed})=>[{alignItems:'center',justifyContent:'center',paddingHorizontal:8,paddingVertical:6,borderRadius:10,backgroundColor:pressed?c.lime:'transparent'}]}>
          <FontAwesome5 name="user-circle" size={17} color={c.green}/>
          {width>=390?<Text style={{color:c.ink,fontSize:10,fontWeight:'700',marginTop:3}}>Profil</Text>:null}
        </Pressable>
      </View>
    </View>:null}
    <View style={{width:'100%',maxWidth:1080,alignSelf:'center',paddingHorizontal:20,paddingTop:18,paddingBottom:4}}>
      {brand&&!showProBar?<BrandLockup/>:null}
      <View style={{marginTop:brand&&!showProBar?22:0,flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:12}}>
        <View style={{flex:1}}>{showBack&&<Btn small kind="line" t="‹ Retour" onPress={goBack} style={{alignSelf:'flex-start',marginBottom:10}}/>}
          <Text style={{fontSize:28,fontWeight:'800',color:c.ink,letterSpacing:-0.6}}>{title}</Text>{sub?<Text style={{color:c.mute,marginTop:4,fontSize:14}}>{sub}</Text>:null}</View>{right}
      </View>
    </View>
    {scroll
      ? <ScrollView style={{flex:1}} contentContainerStyle={contentStyle} keyboardShouldPersistTaps="handled">{children}</ScrollView>
      : <View style={[contentStyle,{flex:1}]}>{children}</View>}
  </SafeAreaView>;
};