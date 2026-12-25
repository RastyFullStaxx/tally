import type { SVGProps } from "react"

/** An icon from its SVG body: a fixed string from the icon set, never user input, so injecting it as HTML is safe. */
export const icon = (body: string) =>
  function Icon(props: SVGProps<SVGSVGElement>) {
    return <svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true" {...props} dangerouslySetInnerHTML={{ __html: body }} />
  }
