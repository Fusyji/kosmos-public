import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

// Zona táctil mínima de 44 px: los tamaños compactos la amplían con un pseudo-elemento invisible.
const HIT_8 = "after:absolute after:-inset-[9px]" // 28 px → 44 px (el borde de 1 px resta 2 px al relleno)
const HIT_4 = "after:absolute after:-inset-[5px]" // 36 px → 44 px

const buttonVariants = cva(
  "group/button relative inline-flex shrink-0 items-center justify-center rounded-full border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-[box-shadow,transform] duration-200 ease-out hover:transition-[color,background-color,border-color,box-shadow,transform] outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring motion-safe:active:not-aria-[haspopup]:scale-[0.97] disabled:pointer-events-none disabled:text-muted-foreground disabled:shadow-none aria-invalid:border-destructive-text aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive-text dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-primary font-semibold text-primary-foreground shadow-[0_8px_20px_-8px_color-mix(in_srgb,var(--primary)_55%,transparent)] hover:bg-primary-hover disabled:bg-surface-sunken",
        outline:
          "border-border bg-background hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground disabled:bg-surface-sunken disabled:border-transparent dark:border-input dark:bg-card dark:hover:bg-muted",
        secondary:
          "bg-surface-sunken text-foreground hover:bg-[color-mix(in_oklch,var(--surface-sunken),var(--foreground)_6%)] aria-expanded:bg-surface-sunken disabled:bg-surface-sunken",
        ghost:
          "hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50",
        destructive:
          "bg-destructive text-destructive-foreground hover:bg-destructive/90 disabled:bg-surface-sunken",
        link: "rounded-md text-link underline underline-offset-[3px] hover:no-underline",
      },
      size: {
        default:
          "h-11 gap-2 px-5 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
        xs: `h-7 gap-1 px-3 text-xs has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 [&_svg:not([class*='size-'])]:size-3 ${HIT_8}`,
        sm: `h-9 gap-1.5 px-3.5 text-[0.8125rem] has-data-[icon=inline-end]:pr-2.5 has-data-[icon=inline-start]:pl-2.5 [&_svg:not([class*='size-'])]:size-3.5 ${HIT_4}`,
        lg: "h-12 gap-2 px-6 text-base has-data-[icon=inline-end]:pr-4 has-data-[icon=inline-start]:pl-4",
        icon: "size-11",
        "icon-xs": `size-7 [&_svg:not([class*='size-'])]:size-3 ${HIT_8}`,
        "icon-sm": `size-9 ${HIT_4}`,
        "icon-lg": "size-12",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
