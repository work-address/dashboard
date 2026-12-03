import { Cross1Icon, StarFilledIcon } from '@radix-ui/react-icons'
import { useTranslation } from 'react-i18next'
import styled from 'styled-components'

import {
  Button,
  IconButton,
  Text,
  Tooltip,
  billingUrl,
  useBreakpoint,
} from '@/shared'

type Props = {
  title: string
  description: string
  /** The button's words; it always opens Billing. */
  cta: string
  dismissHint: string
  onDismiss: () => void
}

/** A line about Premium above the dashboard, with a way to Billing. */
export const PremiumMessage = ({
  title,
  description,
  cta,
  dismissHint,
  onDismiss,
}: Props) => {
  const { t, i18n } = useTranslation()
  const isDesktop = useBreakpoint('isDesktop')

  return (
    <Root align={isDesktop ? 'center' : 'flex-start'}>
      <Body>
        <TitleRow>
          <IconWrap>
            <StarFilledIcon width={14} height={14} />
          </IconWrap>
          <Text weight={'medium'} size={'2'}>
            {title}
          </Text>
        </TitleRow>
        <Text size={'1'} color={'gray'}>
          {description}
        </Text>
      </Body>
      {/* Billing lives on the marketing site, so this leaves the app. `noopener`
          because `target=_blank` otherwise hands the new tab a reference back
          to this window. */}
      <BillingLink
        href={billingUrl(i18n.language)}
        target="_blank"
        rel="noopener noreferrer"
      >
        <Button size={isDesktop ? 'm' : 's'}>{cta}</Button>
      </BillingLink>
      <Tooltip content={dismissHint}>
        <DismissButton
          variant="ghost"
          color="gray"
          radius="full"
          size="1"
          aria-label={t('dashboard.premiumBanner.dismissAlt')}
          onClick={onDismiss}
        >
          <Cross1Icon />
        </DismissButton>
      </Tooltip>
    </Root>
  )
}

const Root = styled.div<{ align: 'center' | 'flex-start' }>`
  position: relative;
  display: flex;
  align-items: ${(p) => p.align};
  gap: var(--ui-space-3);
  padding: var(--ui-space-3) var(--ui-space-7) var(--ui-space-3)
    var(--ui-space-4);
  margin-bottom: var(--ui-section-gap);
  border-radius: var(--ui-control-radius);
  border: var(--ui-border-width) solid var(--ui-line);
  background: var(--ui-surface);
  box-shadow: var(--ui-shadow);

  ${(p) => p.theme.breakpoints.down('md')} {
    flex-direction: column;
    align-items: stretch;
  }
`

const IconWrap = styled.span`
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  color: var(--ui-blue);
`

const TitleRow = styled.span`
  display: flex;
  align-items: center;
  gap: 6px;
`

const Body = styled.div`
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 1px;
  flex: 1;
  text-align: left;

  /*
   * Radix sets line-height on .rt-Text itself at (0,1,0), which a single
   * styled-components class only ties - the winner would then come down to
   * injection order. && doubles the class to (0,2,0) so this reliably wins.
   * Unitless on purpose: --line-height-N is calc(Npx * var(--scaling)), so a
   * hardcoded px value would silently stop responding to --scaling.
   */
  && * {
    line-height: 1.3;
  }
`

const BillingLink = styled.a`
  text-decoration: none;
`

const DismissButton = styled(IconButton)`
  position: absolute;
  top: 5px;
  right: 5px;
`
