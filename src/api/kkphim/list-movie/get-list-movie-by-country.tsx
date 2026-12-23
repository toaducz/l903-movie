import { Movie } from '../get-update-movie'
import { request } from '@/utils/request'
import { queryOptions } from '@tanstack/react-query'
import { Pagination } from '@/types/pagination'
import { kkphim } from '@/utils/env'

type Param = {
  type_slug: string
  keyword: string
  filterCategory: string[]
  filterCountry: string[]
  filterYear: string[]
  filterType: string[]
  sortField: string
  sortType: string
  pagination: Pagination
}

type SeoOnPage = {
  og_type: string
  titleHead: string
  descriptionHead: string
  og_image: string[]
  og_url: string
}

type BreadCrumbItem = {
  name: string
  isCurrent: boolean
  position: number
}

export type SearchResult = {
  seoOnPage: SeoOnPage
  breadCrumb: BreadCrumbItem[]
  titlePage: string
  items: Movie[]
  params: Param
  type_list: string
  APP_DOMAIN_FRONTEND: string
  APP_DOMAIN_CDN_IMAGE: string
}

type ListMovieByCountryRequest = {
  country: string
  page: number
  sort_field?: string
  sort_type?: string
  sort_lang?: string
  category?: string
  year?: string
  limit?: number
}

type ListMovieResponse = {
  data: SearchResult
  msg: string
  status: string
}

export const getListMovieByCountry = ({
  country,
  page = 1,
  sort_field,
  sort_type,
  sort_lang,
  category,
  year,
  limit = 12
}: ListMovieByCountryRequest) => {
  const params: Record<string, unknown> = {
    page,
    ...(sort_field && { sort_field }),
    ...(sort_type && { sort_type }),
    ...(sort_lang && { sort_lang }),
    ...(category && { category }),
    ...(year && { year }),
    ...(limit !== undefined && { limit })
  }

  return queryOptions({
    queryKey: ['get-list-movie-by-country', category, page, limit, year, sort_type, country, sort_field],
    queryFn: () => request<ListMovieResponse>(kkphim, `v1/api/quoc-gia/${country}`, 'GET', params)
  })
}
