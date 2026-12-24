import { Outlet } from 'react-router-dom'
import SiteHeader from './SiteHeader'

/**
 * The frame of every public page: the bar, and the page under it.
 *
 * The bar is mounted here once instead of by each page, so it stays when the page changes. It
 * opens back out as the new page starts at its top, and its highlight slides to the new place;
 * mounted per page it would blink on every click.
 */
export default function SiteFrame() {
  return (
    <>
      <SiteHeader />
      <div id="page" tabIndex={-1}>
        <Outlet />
      </div>
    </>
  )
}
