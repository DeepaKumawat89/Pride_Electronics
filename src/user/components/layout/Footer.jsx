import { memo } from 'react'
import { ArrowRight, Camera, Mail, MessageCircle, Send } from 'lucide-react'
import prismCircuitTechLogo from '../../../../images/Prism Circuit Tech Logo.png'

// ---- Content ----
const LINK_COLUMNS = [
  { title: 'Shop', links: ['Passive Components', 'Electronic Components', 'Connectors', 'PC components', 'Smart power'] },
  { title: 'Help', links: ['Shipping & delivery', 'Returns & refunds', 'About Us', 'Contact us'] },
]

// Labels that open an in-app page; anything not listed renders as plain text.
const PAGE_LINKS = {
  'About Us': { page: 'about', href: '/about-us' },
  'Shipping & delivery': { page: 'shipping', href: '/shipping-and-delivery-policy' },
  'Returns & refunds': { page: 'refunds', href: '/refund-and-cancellation-policy' },
  'Contact us': { page: 'contact', href: '/contact-us' },
  'Privacy Policy': { page: 'privacy', href: '/privacy-policy' },
  'Terms & Conditions': { page: 'terms', href: '/terms-and-conditions' },
}

const LEGAL_LINKS = ['Privacy Policy', 'Terms & Conditions']

const SOCIAL_LINKS = [
  { id: 'camera', icon: Camera },
  { id: 'message', icon: MessageCircle },
  { id: 'send', icon: Send },
]

const COMPANY_DETAILS = [
  { label: 'Operational Office', value: 'Office No. 237, 2nd Floor, XION Mall, Hinjawadi, Pune, Maharashtra – 411057' },
  { label: 'Email', value: 'support@pridecircuit.in', href: 'mailto:support@pridecircuit.in', linkClass: 'break-words transition hover:text-white/80' },
  { label: 'Contact', value: '9607126969', href: 'tel:9607126969', linkClass: 'transition hover:text-white/80' },
  { label: 'GSTIN', value: '27AFUPB6009F2ZG' },
]

const COLUMN_HEADING_CLASS = 'text-xs font-extrabold uppercase tracking-[0.16em] text-white'

// ---- Pieces ----
// Real <a href> for SEO / new-tab support; in-app navigation when onPageOpen is provided.
function PageLink({ label, className, onPageOpen }) {
  const pageLink = PAGE_LINKS[label]
  const handleClick = (event) => {
    if (!onPageOpen) return
    event.preventDefault()
    onPageOpen(pageLink.page)
  }
  return (
    <a href={pageLink.href} onClick={handleClick} className={className}>
      {label}
    </a>
  )
}

function LinkColumn({ title, links, onPageOpen }) {
  return (
    <div>
      <h3 className={COLUMN_HEADING_CLASS}>{title}</h3>
      <ul className="mt-5 space-y-3">
        {links.map((label) => (
          <li key={label}>
            {PAGE_LINKS[label] ? (
              <PageLink
                label={label}
                onPageOpen={onPageOpen}
                className="text-xs font-semibold text-white transition hover:text-white/80"
              />
            ) : (
              <span className="text-xs font-semibold text-white">{label}</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

function CompanyDetails({ onBeSellerClick }) {
  return (
    <div className="col-span-2 sm:col-span-1">
      <h3 className={COLUMN_HEADING_CLASS}>Company</h3>
      <div className="mt-5 space-y-1.5 text-xs font-semibold leading-4 text-white">
        <p>Pride Automation</p>
        {COMPANY_DETAILS.map(({ label, value, href, linkClass }) => (
          <p key={label}>
            <span className="font-extrabold">{label}:</span>{' '}
            {href ? <a href={href} className={linkClass}>{value}</a> : value}
          </p>
        ))}
        <button type="button" onClick={onBeSellerClick} className="text-left transition hover:text-white/80">
          Sell with us
        </button>
      </div>
    </div>
  )
}

// Newsletter form (UI only for now; submission is not wired up).
function NewsletterForm() {
  return (
    <form
      onSubmit={(event) => event.preventDefault()}
      className="flex max-w-lg overflow-hidden rounded-full border border-white/15 bg-white/5 p-1 lg:ml-auto lg:w-full"
    >
      <span className="grid w-11 place-items-center text-white/35"><Mail size={16} /></span>
      <input
        required
        type="email"
        placeholder="Email address"
        className="min-w-0 flex-1 bg-transparent text-xs text-white outline-none placeholder:text-white/30"
      />
      <button className="grid size-10 place-items-center rounded-full bg-[#ffb000] text-slate-950" aria-label="Subscribe">
        <ArrowRight size={16} />
      </button>
    </form>
  )
}

// ---- Footer ----
function Footer({ onBeSellerClick, onPageOpen }) {
  return (
    <footer className="bg-[#17211d] text-white">
      <div className="mx-auto max-w-[1440px] px-4 py-12 sm:px-6 lg:px-10 lg:py-16">
        {/* Brand + link columns */}
        <div className="grid gap-12 border-b border-white/10 pb-12 lg:grid-cols-[1.3fr_2fr]">
          <div>
            <img
              src={prismCircuitTechLogo}
              alt="Pride Circuit"
              width="2170"
              height="725"
              loading="lazy"
              decoding="async"
              className="block h-auto w-56 mix-blend-screen sm:w-64"
            />
            <p className="mt-5 max-w-sm text-sm leading-7 text-white/50">
              Better electronics, thoughtfully chosen. Built for curious minds,
              creators, and everyday life.
            </p>
            <div className="mt-6 flex gap-2">
              {SOCIAL_LINKS.map(({ id, icon: Icon }) => (
                <a
                  key={id}
                  href="#"
                  aria-label="Social profile"
                  className="grid size-9 place-items-center rounded-full border border-white/10 text-white/60 transition hover:border-white hover:text-white"
                >
                  <Icon size={15} />
                </a>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3">
            {LINK_COLUMNS.map((column) => (
              <LinkColumn key={column.title} title={column.title} links={column.links} onPageOpen={onPageOpen} />
            ))}
            <CompanyDetails onBeSellerClick={onBeSellerClick} />
          </div>
        </div>

        {/* Newsletter */}
        <div className="grid gap-8 border-b border-white/10 py-10 lg:grid-cols-2 lg:items-end">
          <div>
            <h3 className="text-xl font-extrabold tracking-tight">Good tech. Good emails.</h3>
            <p className="mt-2 text-xs text-white/45">Product drops, useful guides, and offers worth opening.</p>
          </div>
          <NewsletterForm />
        </div>

        {/* Bottom bar */}
        <div className="flex flex-col gap-3 pt-7 text-[10px] font-semibold text-white sm:flex-row sm:items-center sm:justify-between">
          <p>© 2026 Pride Circuit. Operated by Pride Automation.</p>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {LEGAL_LINKS.map((label) => (
              <PageLink key={label} label={label} onPageOpen={onPageOpen} className="transition hover:text-white/80" />
            ))}
          </div>
        </div>
      </div>
    </footer>
  )
}

// Footer content is static, so skip re-renders unless the handlers change.
export default memo(Footer)