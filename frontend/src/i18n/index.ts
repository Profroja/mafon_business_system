import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import sw from './sw'
import en from './en'

const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('mafon-lang') : null

i18n.use(initReactI18next).init({
  resources: { sw: { translation: sw }, en: { translation: en } },
  lng: saved === 'en' ? 'en' : 'sw', // Swahili unless the user switched to English
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
})

i18n.on('languageChanged', (lng) => {
  localStorage.setItem('mafon-lang', lng)
  document.documentElement.lang = lng
})
document.documentElement.lang = i18n.language

export default i18n

/** Pick the right language from a { sw, en } value */
export function loc(v: { sw: string; en: string } | undefined) {
  if (!v) return ''
  return i18n.language === 'en' ? v.en : v.sw
}
