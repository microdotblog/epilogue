import { AppState, Platform } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import * as Application from 'expo-application'

let in_flight = false
let last_token = null
let last_sent_at = 0

export async function reportStats(token) {
  if (!token || in_flight || AppState.currentState !== 'active') return
  if (token === last_token && Date.now() - last_sent_at < 5 * 60 * 1000) return

  in_flight = true
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 15000)
  try {
    let install_id = await AsyncStorage.getItem('StatsInstallID')
    if (!install_id) {
      // random installation identity, unrelated to device identifiers or account tokens
      install_id = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)
      await AsyncStorage.setItem('StatsInstallID', install_id)
    }
    const response = await fetch('https://micro.blog/account/stats', {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        app_name: 'Epilogue',
        platform: Platform.OS,
        os_version: String(Platform.OS === 'android' ? Platform.constants?.Release || Platform.Version : Platform.Version),
        app_version: Application.nativeApplicationVersion || '',
        app_build: Application.nativeBuildVersion || '',
        install_id
      })
    })
    if (response.ok) {
      last_token = token
      last_sent_at = Date.now()
    }
  }
  catch {
    // reporting must never interrupt use of the app; retry on the next activity
  }
  finally {
    clearTimeout(timeout)
    in_flight = false
  }
}
