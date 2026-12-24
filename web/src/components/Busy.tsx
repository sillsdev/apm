import { Box, CircularProgress, Typography } from '@mui/material';

interface IProps {
  /** Shown under the spinner. */
  message?: string;
}

export default function Busy({ message }: IProps) {
  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
        height: '100%',
      }}
    >
      <CircularProgress size={50} />
      {message && (
        <Typography
          sx={{
            bgcolor: 'custom.black',
            color: 'white',
            px: 2,
            py: 1,
            borderRadius: 2,
          }}
        >
          {message}
        </Typography>
      )}
    </Box>
  );
}
