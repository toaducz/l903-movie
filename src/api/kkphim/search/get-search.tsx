import { Pagination } from '@/types/pagination'
import { Movie } from '../get-update-movie'
import { request } from '@/utils/request'
import { queryOptions } from '@tanstack/react-query'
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

// type BreadCrumb = BreadCrumbItem[];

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

type SearchByNameRequest = {
  keyword: string
  page: number
  category?: string
  country?: string
  year?: string
  sort_field?: string
  sort_type?: string
}

type SearchResponse = {
  data: SearchResult
  msg: string
  status: string
}

export const getSearchByName = ({
  keyword,
  page = 1,
  limit = 12,
  category,
  country,
  year,
  sort_field,
  sort_type
}: SearchByNameRequest & { limit?: number }) => {
  const params: Record<string, unknown> = {
    keyword,
    page,
    ...(limit !== undefined && { limit }),
    ...(category && { category }),
    ...(country && { country }),
    ...(year && { year }),
    ...(sort_field && { sort_field }),
    ...(sort_type && { sort_type })
  }

  return queryOptions({
    queryKey: ['get-search-by-name', keyword, page, limit, category, country, year, sort_field, sort_type],
    queryFn: () => request<SearchResponse>(kkphim, `v1/api/tim-kiem`, 'GET', params),
    staleTime: 1000 * 60 * 5
  })
}
