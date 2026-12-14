// Иконки категорий: имя → компонент lucide (в объекте категории хранится имя).
// ICON_NAMES — порядок в выборе иконки: еда, транспорт, дом, здоровье, досуг, люди, деньги.
import {
  Baby, Beer, Bike, BookOpen, Briefcase, Bus, Car, Cigarette, Coffee, Droplet, Dumbbell, Ellipsis, Film, Flower2, Fuel, Gamepad2, Gift,
  GraduationCap, HandCoins, HeartPulse, House, Landmark, Laptop, Lightbulb, type LucideIcon, Music, PawPrint, Percent, PiggyBank, Pill,
  Pizza, Plane, Receipt, Scissors, Shirt, ShoppingBag, ShoppingCart, Smartphone, Sofa, Sparkles, Stethoscope, Ticket, TrainFront, TreePalm,
  Tv, Utensils, Wifi, Wine, Wrench,
} from 'lucide-react'

export const ICONS: Record<string, LucideIcon> = {
  'shopping-cart': ShoppingCart, 'shopping-bag': ShoppingBag, coffee: Coffee, utensils: Utensils, pizza: Pizza, wine: Wine, beer: Beer,
  bus: Bus, car: Car, fuel: Fuel, 'train-front': TrainFront, plane: Plane, bike: Bike,
  house: House, lightbulb: Lightbulb, droplet: Droplet, wrench: Wrench, sofa: Sofa, wifi: Wifi, smartphone: Smartphone, tv: Tv,
  'heart-pulse': HeartPulse, pill: Pill, stethoscope: Stethoscope, dumbbell: Dumbbell, scissors: Scissors, sparkles: Sparkles,
  film: Film, 'gamepad-2': Gamepad2, music: Music, 'book-open': BookOpen, ticket: Ticket, 'tree-palm': TreePalm, cigarette: Cigarette,
  gift: Gift, 'flower-2': Flower2, shirt: Shirt, 'paw-print': PawPrint, baby: Baby, 'graduation-cap': GraduationCap,
  briefcase: Briefcase, laptop: Laptop, percent: Percent, 'hand-coins': HandCoins, 'piggy-bank': PiggyBank, landmark: Landmark, receipt: Receipt,
  ellipsis: Ellipsis,
}
export const ICON_NAMES = Object.keys(ICONS)
