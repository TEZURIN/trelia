// Название и описание продукта — из brand.config.json (SPEC.md 9). В коде имя не пишем.
import config from '../../brand.config.json'

export const brand = {
  name: config.name,
  shortName: config.shortName,
  /** Слоган на экране входа; description — для поисковиков и описания при установке. */
  tagline: config.tagline,
  description: config.description,
  supportEmail: config.supportEmail,
}
