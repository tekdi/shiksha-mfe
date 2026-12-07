import React from 'react';
import { Box, Typography, Card, CardContent } from '@mui/material';
import { useTranslation } from '@shared-lib';

interface StatsCardProps {
  totalTrainers: number;
  completedTrainers: number;
  userRole?: string;
  trainers?: unknown[];
}

const StatsCard: React.FC<StatsCardProps> = ({ totalTrainers, completedTrainers }) => {
  const { t } = useTranslation();

  return (
    <Box sx={{ display: 'flex', gap: 2, mb: 3 }}>
      <Card sx={{ flex: 1, borderRadius: '12px', boxShadow: '0 2px 8px rgba(0,0,0,0.05)', border: '1px solid #f0f0f0' }}>
        <CardContent sx={{ p: '1px !important', textAlign: 'center' }}>
          <Typography sx={{ fontSize: '18px', fontWeight: 700,fontFamily:'Inter', color: '#1A1A1A' }}>
            {totalTrainers}
          </Typography>
          <Typography sx={{ fontSize: '9px',fontWeight:400,fontFamily:'Inter', color: '#999' }}>
            {t("CFL_DASHBOARD.LEARNERS")}
          </Typography>
        </CardContent>
      </Card>
      <Card sx={{ flex: 1.5, borderRadius: '12px', boxShadow: '0 2px 8px rgba(0,0,0,0.05)', border: '1px solid #f0f0f0' }}>
        <CardContent sx={{ p: '1px !important', textAlign: 'center' }}>
          <Typography sx={{ fontSize: '18px', fontWeight: 700,fontFamily:'Inter', color: '#1A1A1A' }}>
            {completedTrainers}/{totalTrainers}
          </Typography>
          <Typography sx={{ fontSize: '9px',fontWeight:400,fontFamily:'Inter', color: '#999' }}>
            {t("CFL_DASHBOARD.LEARNERS_COMPLETED_NEW_CONTENT")}
          </Typography>
        </CardContent>
      </Card>
    </Box>
  );
};

export default StatsCard;
