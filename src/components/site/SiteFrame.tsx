import { useEffect } from 'react'
import { Outlet } from 'react-router-dom'
import { watchFresh } from '../../lib/fresh'
import SiteHeader from './SiteHeader'
import { usePageTravel, type PageAt } from './usePageTravel'
import { useStrip } from './useStrip'

/** Pages that hold an answer somebody paid for, a step they are on or words they are writing. */
const KEEPS = /^\/(check|stellar|contact|explorer)(\/|$)/
const nothingToLose = () =>
  !KEEPS.test(window.location.pathname) &&
  !document.querySelector('[role="dialog"], [data-open="true"]') &&
  ![...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')].some((f) => f.value && !['radio', 'checkbox', 'range', 'hidden'].includes(f.type))

/**
 * The frame of every public page: the bar, and the page under it.
 *
 * The bar is mounted here once instead of by each page, so it stays when the page changes. It
 * opens back out as the new page starts at its top, and its highlight slides to the new place;
 * mounted per page it would blink on every click.
 */
export default function SiteFrame({ pageAt }: { pageAt: PageAt }) {
  usePageTravel(pageAt)
  useStrip()
  useEffect(() => watchFresh(nothingToLose), [])
  return (
    <>
      <SiteHeader />
      <div id="page" tabIndex={-1}>
        <Outlet />
      </div>
    </>
  )
}
