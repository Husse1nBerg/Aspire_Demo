import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import { Container, Grid, Card, CardContent, CardHeader, Typography, TextField, Button, Box, CircularProgress, Divider, Alert, Table, TableBody, TableCell, TableContainer, TableHead, TableRow } from '@mui/material';
import { createTheme, ThemeProvider } from '@mui/material/styles';
import PricingChart from './PricingChart';
import './App.css';

// Import Icons
import SettingsIcon from '@mui/icons-material/Settings';
import TravelExploreIcon from '@mui/icons-material/TravelExplore';
import InsightsIcon from '@mui/icons-material/Insights';
import UploadIcon from '@mui/icons-material/Upload';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import LanIcon from '@mui/icons-material/Lan';
import BarChartIcon from '@mui/icons-material/BarChart';

// Define a professional theme for the dashboard
const theme = createTheme({
  palette: {
    primary: { main: '#007BFF' },
    secondary: { main: '#6c757d' },
    background: { default: '#f0f2f5' },
  },
  typography: {
    fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
    h4: { fontWeight: 700 },
    h6: { fontWeight: 600 },
  },
  components: {
    MuiCard: {
      styleOverrides: {
        root: {
          borderRadius: 12,
          boxShadow: '0 4px 20px rgba(0,0,0,0.05)',
          height: '100%',
        },
      },
    },
  },
});

const kpiCards = [
  { key: 'adr', label: 'ADR', prefix: '$' },
  { key: 'revpar', label: 'RevPAR', prefix: '$' },
  { key: 'projected_occupancy_percent', label: 'Occupancy', suffix: '%' },
  { key: 'projected_revenue', label: 'Est. Revenue', prefix: '$' }
];

const IntegrationStatus = ({ service, connected }) => (
  <Box className="integration-status">
    <Box className={`status-indicator ${connected ? 'status-connected' : ''}`}></Box>
    <Typography variant="body2">{service}</Typography>
  </Box>
);

function App() {
  const [date, setDate] = useState(new Date());
  const [details, setDetails] = useState('');
  const [hotelConfig, setHotelConfig] = useState({ total_rooms: 150, base_occupancy: 70 });
  const [logMessages, setLogMessages] = useState([]);
  const [finalResult, setFinalResult] = useState('');
  const [chartData, setChartData] = useState(null);
  const [kpiData, setKpiData] = useState(null);
  const [competitorData, setCompetitorData] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [pushStatus, setPushStatus] = useState('idle');

  const handleConfigChange = (e) => setHotelConfig({ ...hotelConfig, [e.target.name]: parseInt(e.target.value) });
  const handlePushPrices = () => { setPushStatus('pushing'); setTimeout(() => setPushStatus('success'), 1500); };

  const handleSubmit = async () => {
    setIsLoading(true);
    setPushStatus('idle');
    setLogMessages([]);
    setFinalResult('');
    setChartData(null);
    setKpiData(null);
    setCompetitorData([]);

    const requestBody = { date: date.toISOString().split('T')[0], details, ...hotelConfig };
    const response = await fetch('http://127.0.0.1:5000/api/get_price_recommendation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody)
    });

    const reader = response.body.getReader();
    const decoder = new TextDecoder();

    const readStream = () => {
      reader.read().then(({ done, value }) => {
        if (done) { setIsLoading(false); return; }
        const chunk = decoder.decode(value);
        const events = chunk.split('\n\n').filter(Boolean);
        events.forEach(eventString => {
          try {
            const eventType = eventString.match(/event: (.*)/)[1];
            const dataString = eventString.match(/data: (.*)/s)[1];
            const data = JSON.parse(dataString);

            if (eventType === 'end_stream') { setIsLoading(false); return; }

            if (eventType === 'final_result') {
              const outputText = data.output;
              const jsonMatch = outputText.match(/---JSON_START---([\s\S]*?)---JSON_END---/);
              if (jsonMatch && jsonMatch[1]) {
                const markdownPart = outputText.substring(0, jsonMatch.index).trim();
                const jsonData = JSON.parse(jsonMatch[1]);
                
                setFinalResult(markdownPart);
                setKpiData(jsonData.kpis);

                if (jsonData.competitors && jsonData.competitors.length > 0) {
                    const prices = jsonData.competitors.map(c => c.price);
                    const recommendedPrice = jsonData.recommended_price;
                    const allPrices = [...prices, recommendedPrice].sort((a, b) => b - a);
                    const rank = allPrices.indexOf(recommendedPrice) + 1;
                    
                    const rankedCompetitors = jsonData.competitors.map(c => ({...c, rank: allPrices.indexOf(c.price) + 1}));
                    setCompetitorData([{ name: 'Ampli-AI Recommended', price: recommendedPrice, source: 'AI Agent', rank }, ...rankedCompetitors]);

                    const avgCompetitorPrice = prices.reduce((a, b) => a + b, 0) / prices.length;
                    setChartData({
                        labels: ['Avg. Competitor', 'Our Price'],
                        data: [avgCompetitorPrice.toFixed(2), recommendedPrice.toFixed(2)],
                        colors: ['#FFC107', '#007BFF']
                    });
                }
              } else {
                setFinalResult(outputText);
              }
            } else {
              setLogMessages(prev => [...prev, { type: eventType, data: data }]);
            }
          } catch (e) { console.error("Failed to parse event string:", eventString, e); }
        });
        readStream();
      });
    };
    readStream();
  };

  return (
    <ThemeProvider theme={theme}>
      <LocalizationProvider dateAdapter={AdapterDateFns}>
        <Container maxWidth="xl" sx={{ py: 4 }}>
          <Typography variant="h4" component="h1" className="dashboard-header">Ampli-AI Revenue Engine</Typography>
          <Grid container spacing={3}>
            {/* Left Column */}
            <Grid item xs={12} lg={4} sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <Card className="mui-card">
                <CardHeader title="Configuration" avatar={<SettingsIcon color="primary"/>}/>
                <CardContent>
                  <Box sx={{ display: 'flex', gap: 2, mb: 2 }}>
                    <TextField label="Total Rooms" name="total_rooms" type="number" defaultValue={hotelConfig.total_rooms} onChange={handleConfigChange} fullWidth size="small" />
                    <TextField label="Base Occupancy %" name="base_occupancy" type="number" defaultValue={hotelConfig.base_occupancy} onChange={handleConfigChange} fullWidth size="small" />
                  </Box>
                  <DatePicker label="Target Date" value={date} onChange={(newDate) => setDate(newDate)} renderInput={(params) => <TextField {...params} fullWidth size="small" />} sx={{ mb: 2 }}/>
                  <TextField label="Custom Rules & Context" multiline rows={3} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="e.g., 'Never price below Hilton'" fullWidth size="small" sx={{ mb: 2 }}/>
                  <Button variant="contained" onClick={handleSubmit} disabled={isLoading} fullWidth size="large">{isLoading ? <CircularProgress size={24} color="inherit" /> : 'Generate Recommendation'}</Button>
                </CardContent>
              </Card>
              <Card className="mui-card">
                <CardHeader title="System Integrations" avatar={<LanIcon color="primary"/>}/>
                <CardContent><IntegrationStatus service="RoomMaster (PMS)" connected={true}/><IntegrationStatus service="Seekda (CM)" connected={true}/></CardContent>
              </Card>
              <Card className="mui-card">
                <CardHeader title="AI Agent Log" avatar={<TravelExploreIcon color="primary"/>}/>
                <CardContent className="log-box">
                    {logMessages.map((msg, index) => (<pre key={index} className={`log-message log-${msg.type}`}><strong>{msg.type}:</strong> {JSON.stringify(msg.data, null, 2)}</pre>))}
                    {isLoading && !logMessages.length && <Typography color="text.secondary">Waiting for agent to start...</Typography>}
                </CardContent>
              </Card>
            </Grid>
            
            {/* Right Column */}
            <Grid item xs={12} lg={8} sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
               <Card className="mui-card">
                <CardHeader title="Analysis & Recommendation" avatar={<InsightsIcon color="primary"/>}/>
                <CardContent>
                  {finalResult ? (
                    <>
                      <Box className="markdown-results"><ReactMarkdown>{finalResult}</ReactMarkdown></Box>
                      <Box sx={{ mt: 2, pt: 2, borderTop: '1px solid #eee' }}>
                        {pushStatus === 'idle' && <Button variant="contained" color="success" startIcon={<UploadIcon />} onClick={handlePushPrices}>Push Prices to Channels</Button>}
                        {pushStatus === 'pushing' && <CircularProgress color="success" />}
                        {pushStatus === 'success' && <Alert severity="success" icon={<CheckCircleIcon fontSize="inherit"/>}>Prices successfully pushed via Seekda.</Alert>}
                      </Box>
                    </>
                  ) : <Typography color="text.secondary" sx={{ p: 2, textAlign: 'center' }}>{isLoading ? 'Agent is working...' : 'Results will appear here...'}</Typography>}
                </CardContent>
              </Card>

              <Grid container spacing={3}>
                <Grid item xs={12} lg={7}>
                   <Card className="mui-card">
                    <CardHeader title="Competitor Price Ranking"/>
                    <TableContainer><Table size="small" className="competitor-table">
                      <TableHead><TableRow><TableCell>Hotel</TableCell><TableCell>Source</TableCell><TableCell align="right">Price</TableCell><TableCell align="center">Rank</TableCell></TableRow></TableHead>
                      <TableBody>
                        {competitorData.map((row) => (
                          <TableRow key={row.name} className={row.name.includes('Ampli-AI') ? 'our-price-row' : ''}>
                            <TableCell><strong>{row.name}</strong></TableCell><TableCell>{row.source}</TableCell>
                            <TableCell align="right"><strong>${row.price.toFixed(2)}</strong></TableCell>
                            <TableCell align="center"><span className={`rank-badge rank-${row.rank <= 3 ? row.rank : 'other'}`}>{row.rank}</span></TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table></TableContainer>
                  </Card>
                </Grid>
                <Grid item xs={12} lg={5}>
                  <Card className="mui-card">
                    <CardHeader title="Projected KPIs" />
                    <CardContent><Grid container spacing={2}>
                      {kpiCards.map(kpi => (
                        <Grid item xs={6} key={kpi.key} className="kpi-card">
                          <Typography className="kpi-value">{kpi.prefix}{kpiData ? kpiData[kpi.key] : '...'}{kpi.suffix}</Typography>
                          <Typography className="kpi-label">{kpi.label}</Typography>
                        </Grid>
                      ))}
                    </Grid></CardContent>
                  </Card>
                  <Card className="mui-card" sx={{ mt: 3 }}>
                    <CardHeader title="Market Position" avatar={<BarChartIcon color="primary" />}/>
                    <CardContent>{chartData ? <PricingChart chartData={chartData} /> : <Typography color="text.secondary" sx={{ textAlign: 'center' }}>Chart will appear here...</Typography>}</CardContent>
                  </Card>
                </Grid>
              </Grid>
            </Grid>
          </Grid>
        </Container>
      </LocalizationProvider>
    </ThemeProvider>
  );
}

export default App;