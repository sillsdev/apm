import { Card, CardProps, SxProps, Theme } from '@mui/material';

interface IProps extends Omit<CardProps, 'sx'> {
  done?: boolean;
  sx?: SxProps<Theme>;
}

export function InternalizationResourceCard({
  done,
  sx = [],
  children,
  ...rest
}: IProps) {
  return (
    <Card
      elevation={0}
      {...rest}
      sx={[
        {
          width: '100%',
          minHeight: 'clamp(7.5rem, 16vw, 9rem)',
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          gap: 0.5,
          border: '2px solid',
          borderColor: done ? 'grey.400' : 'grey.700',
          borderRadius: 2,
          backgroundColor: 'background.paper',
          color: done ? 'grey.400' : 'text.primary',
          px: 2,
          py: 1.5,
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      {children}
    </Card>
  );
}

export default InternalizationResourceCard;
