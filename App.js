import React from 'react';
import { Text, useWindowDimensions } from 'react-native';
import { NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Provider, useStore } from './store';
import { c } from './ui';
import {
  Login,
  ResetPassword,
  SignUp,
  Splash,
  SiteMaintenance,
  About,
  Home,
  AdminHome,
  AdminSettings,
  AdminUsers,
  AdminBilling,
  AdminActivity,
  Subscription,
  AdminProperties,
  Tenants,
  TenantDetail,
  AddTenant,
  AddDue,
  Dues,
  Pay,
  Threads,
  Chat,
  Announcement,
  Receipts,
  Leases,
  Maintenance,
  Expenses,
  Reports,
  Profile,
  ProfessionalDirectory,
} from './screens';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

function Tabs() {
  const { s } = useStore();
  const { width } = useWindowDimensions();
  const wide = width >= 960;
  const isOwner = s.isOwner;
  const isAdmin = s.isAdmin;
  const tabOptions = (title, icon, badge) => ({
    title,
    tabBarBadge: badge || undefined,
    tabBarIcon: ({ color, size }) => <Text style={{ color, fontSize: size || 20, lineHeight: size || 20 }}>{icon}</Text>,
  });
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarPosition: wide ? 'left' : 'bottom',
        tabBarVariant: wide ? 'material' : 'uikit',
        tabBarLabelPosition: wide ? 'beside-icon' : 'below-icon',
        tabBarActiveTintColor: c.green,
        tabBarInactiveTintColor: c.mute,
        tabBarActiveBackgroundColor: c.lime,
        tabBarStyle: wide
          ? { backgroundColor: c.card, borderRightWidth: 1, borderRightColor: c.line, width: 232, paddingHorizontal: 12, paddingVertical: 16 }
          : { backgroundColor: c.card, borderTopWidth: 1, borderTopColor: c.line, height: 76, paddingHorizontal: 8, paddingTop: 8, paddingBottom: 8 },
        tabBarItemStyle: wide
          ? { minHeight: 48, borderRadius: 12, paddingHorizontal: 12, marginVertical: 3 }
          : { minHeight: 56, borderRadius: 12, marginHorizontal: 3 },
        tabBarLabelStyle: { fontWeight: '700', fontSize: 12 },
        tabBarBadgeStyle: { backgroundColor: c.coral, color: c.card },
        tabBarHideOnKeyboard: true,
      }}
    >
      <Tab.Screen
        name="Home"
        component={isAdmin ? AdminHome : Home}
        options={tabOptions(isAdmin ? 'Admin' : 'Accueil', '⌂')}
      />
      {(isOwner || (!isAdmin && (
        s.canManage('properties_tenants') ||
        s.canManage('leases_dues') ||
        s.canManage('payments') ||
        s.canManage('maintenance') ||
        s.canManage('announcements_messages')
      ))) && <Tab.Screen name="Tenants" component={Tenants} options={tabOptions('Locataires', '♙')} />}
      {!isAdmin && <Tab.Screen name="Threads" component={Threads} options={tabOptions('Messages', '✉')} />}
      {!isAdmin && (
        <Tab.Screen
          name="Dues"
          component={Dues}
          options={tabOptions(isOwner || s.canManage('leases_dues') ? 'Échéances' : 'Factures', '◷')}
        />
      )}
      {!isAdmin && <Tab.Screen name="Receipts" component={Receipts} options={tabOptions('Reçus', '▤')} />}
    </Tab.Navigator>
  );
}

function Root() {
  const { s } = useStore();
  const maintenance = s.appSettings?.maintenance_mode && s.profile?.role !== 'admin';
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="Splash" component={Splash} options={{ gestureEnabled: false }} />
      {s.passwordRecovery ? (
        <Stack.Screen name="ResetPassword" component={ResetPassword} />
      ) : maintenance ? (
        <>
          <Stack.Screen name="SiteMaintenance" component={SiteMaintenance} />
          <Stack.Screen name="Login" component={Login} />
        </>
      ) : !s.profile ? (
        <>
          <Stack.Screen name="Login" component={Login} />
          <Stack.Screen name="SignUp" component={SignUp} />
        </>
      ) : (
        <>
          <Stack.Screen name="Tabs" component={Tabs} />
          {s.isAdmin ? (
            <>
              <Stack.Screen name="Chat" component={Chat} />
              <Stack.Screen name="AdminUsers" component={AdminUsers} />
              <Stack.Screen name="AdminSettings" component={AdminSettings} />
              <Stack.Screen name="AdminBilling" component={AdminBilling} />
              <Stack.Screen name="AdminActivity" component={AdminActivity} />
            </>
          ) : (
            <>
              <Stack.Screen name="Chat" component={Chat} />
              <Stack.Screen name="About" component={About} />
              <Stack.Screen name="Pay" component={Pay} />
              <Stack.Screen name="TenantDetail" component={TenantDetail} />
              <Stack.Screen name="AddTenant" component={AddTenant} />
              <Stack.Screen name="AddDue" component={AddDue} />
              <Stack.Screen name="Subscription" component={Subscription} />
              <Stack.Screen name="AdminProperties" component={AdminProperties} />
              <Stack.Screen name="Announcement" component={Announcement} />
              <Stack.Screen name="Leases" component={Leases} />
              <Stack.Screen name="Maintenance" component={Maintenance} />
              <Stack.Screen name="Expenses" component={Expenses} />
              <Stack.Screen name="Reports" component={Reports} />
              <Stack.Screen name="ProfessionalDirectory" component={ProfessionalDirectory} />
            </>
          )}
          <Stack.Screen name="Profile" component={Profile} />
        </>
      )}
    </Stack.Navigator>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <Provider>
        <StatusBar style="dark" />
        <NavigationContainer
          theme={{ ...DefaultTheme, colors: { ...DefaultTheme.colors, background: c.bg } }}
        >
          <Root />
        </NavigationContainer>
      </Provider>
    </SafeAreaProvider>
  );
}
