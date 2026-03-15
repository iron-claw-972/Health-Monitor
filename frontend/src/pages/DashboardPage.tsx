import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Box, Typography, List, ListItem, ListItemText, Paper, CircularProgress, Checkbox, ListItemIcon, ListItemButton, Grid, AppBar, Toolbar, Button, Container, Select, MenuItem, Fab, Zoom, useScrollTrigger, TextField, InputAdornment, IconButton, Accordion, AccordionSummary, AccordionDetails } from '@mui/material';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { getLogChannels, getTelemetryData, getLogSummary, getLogFiles } from '../services/api';
import type { Channel, TelemetryDataPoint, LogFile, SummaryData, SummaryStats } from '../services/api';
import { Chart as ChartJS, LinearScale, PointElement, LineElement, Title, Tooltip as ChartTooltip, Legend } from 'chart.js';
import { Line } from 'react-chartjs-2';
import HomeIcon from '@mui/icons-material/Home';
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp';
import SearchIcon from '@mui/icons-material/Search';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import FolderIcon from '@mui/icons-material/Folder';

ChartJS.register(LinearScale, PointElement, LineElement, Title, ChartTooltip, Legend);

// STRICT WHITELIST - Only these attributes will be visible in the Plot View
const WHITELIST_CHANNELS = [
    "/Drive/Module0/DriveCurrentAmps", "/Drive/Module0/TurnCurrentAmps",
    "/Drive/Module1/DriveCurrentAmps", "/Drive/Module1/TurnCurrentAmps",
    "/Drive/Module2/DriveCurrentAmps", "/Drive/Module2/TurnCurrentAmps",
    "/Drive/Module3/DriveCurrentAmps", "/Drive/Module3/TurnCurrentAmps",
    "/DriverStation/EmergencyStop", "/Hood/MotorCurrent",
    "/Intake/LeftCurrent", "/Intake/RightCurrent",
    "/LinearClimb/MotorCurrent", "/PowerDistribution/ChannelCurrent",
    "/PowerDistribution/Faults", "/PowerDistribution/StickyFaults",
    "/PowerDistribution/Temperature", "/PowerDistribution/TotalCurrent",
    "/PowerDistribution/Voltage", "/RealOutputs/Alerts/errors",
    "/RealOutputs/Alerts/warnings", "/RealOutputs/Drivetrain/AccelerationFaults",
    "/RealOutputs/Hood/Voltage", "/RealOutputs/LoggedRobot/FullCycleMS",
    "/RealOutputs/LoggedRobot/UserCodeMS", "/RealOutputs/PathPlanner/errors",
    "/RealOutputs/PathPlanner/warnings", "/RealOutputs/PhotonAlerts/errors",
    "/RealOutputs/PhotonAlerts/warnings", "/RealOutputs/Turret/Voltage",
    "/Spindexer/SpindexerCurrent", "/SystemStats/BatteryCurrent",
    "/SystemStats/BatteryVoltage", "/SystemStats/BrownedOut",
    "/SystemStats/BrownoutVoltage", "/SystemStats/CANBus/OffCount",
    "/SystemStats/CANBus/ReceiveErrorCount", "/SystemStats/CANBus/TransmitErrorCount",
    "/SystemStats/CANBus/TxFullCount", "/SystemStats/CANBus/Utilization",
    "/SystemStats/CPUTempCelsius", "/Turret/MotorCurrent",
    "/Turret/MotorVoltage", "/Vision/CameraBackLeft/Results0/latency_ms",
    "/Vision/CameraBackLeft/Results1/latency_ms", "/Vision/CameraBackLeft/Results2/latency_ms",
    "/Vision/CameraBackLeft/Results3/latency_ms", "/Vision/CameraBackLeft/Results4/latency_ms",
    "/Vision/CameraBackRight/Results0/latency_ms", "/Vision/CameraBackRight/Results1/latency_ms",
    "/Vision/CameraBackRight/Results2/latency_ms", "/Vision/CameraBackRight/Results3/latency_ms",
    "/Vision/CameraBackRight/Results4/latency_ms",
    "/CameraPublisher/CameraBackLeft/Property/white_balance_temperature",
    "/CameraPublisher/CameraBackLeft/PropertyInfo/white_balance_temperature/max",
    "/CameraPublisher/CameraBackLeft/PropertyInfo/white_balance_temperature/min",
    "/CameraPublisher/CameraBackLeft/PropertyInfo/white_balance_temperature/step",
    "/CameraFrontRight/Property/white_balance_temperature",
    "/CameraPublisher/CameraFrontRight/PropertyInfo/white_balance_temperature/max",
    "/CameraPublisher/CameraFrontRight/PropertyInfo/white_balance_temperature/min",
    "/CameraPublisher/CameraFrontRight/PropertyInfo/white_balance_temperature/step",
    "/PathPlanner/currentPose", "/PathPlanner/currentPose/translation/x",
    "/PathPlanner/currentPose/translation/y", "/SmartDashboard/Alerts/errors",
    "/SmartDashboard/Alerts/warnings", "/SmartDashboard/PathPlanner/errors",
    "/SmartDashboard/PathPlanner/warnings", "/SmartDashboard/PhotonAlerts/errors",
    "/SmartDashboard/PhotonAlerts/warnings", "/photonvision/CameraBackLeft/fpsLimit",
    "/photonvision/CameraBackLeft/fpsLimitRequest", "/photonvision/CameraBackLeft/latencyMillis",
    "/photonvision/CameraBackRight/fpsLimit", "/photonvision/CameraBackRight/fpsLimitRequest",
    "/photonvision/CameraBackRight/latencyMillis", "/photonvision/CameraFrontLeft/fpsLimit",
    "/photonvision/CameraFrontLeft/fpsLimitRequest", "/photonvision/CameraFrontLeft/latencyMillis",
    "/photonvision/CameraFrontRight/fpsLimit", "/photonvision/CameraFrontRight/fpsLimitRequest",
    "/photonvision/CameraFrontRight/latencyMillis"
];

interface TreeNode {
  name: string;
  fullName: string;
  channel?: Channel;
  children: { [key: string]: TreeNode };
}

const DashboardPage: React.FC = () => {
  const { logId } = useParams<{ logId: string }>();
  const [searchParams] = useSearchParams();
  const [channels, setChannels] = useState<Channel[]>([]);
  const [selectedChannels, setSelectedChannels] = useState<number[]>([]);
  const [telemetryData, setTelemetryData] = useState<{ [key: number]: TelemetryDataPoint[] }>({});
  const [loadingChannels, setLoadingChannels] = useState<{ [key: number]: boolean }>({});
  const [logInfo, setLogInfo] = useState<LogFile | null>(null);
  const [summary, setSummary] = useState<SummaryData | null>(null);
  const [searchTerm, setSearchTerm] = useState('');

  const [filterMode, setFilterMode] = useState<'RobotRun' | 'Match'>('RobotRun');
  const [lookback, setLookback] = useState<string>('All');

  const trigger = useScrollTrigger({ disableHysteresis: true, threshold: 100 });
  const scrollToTop = () => window.scrollTo({ top: 0, behavior: 'smooth' });

  const getStatusColor = (name: string, stats: SummaryStats): string => {
    if (stats.count === 0) return 'grey';
    const n = name.toLowerCase();
    if (n.includes('brownedout') || n.includes('fault') || n.includes('emergencystop')) return stats.max > 0 ? 'red' : 'green';
    if (n.includes('errorcount') || n.includes('offcount')) return stats.max > 10 ? 'red' : 'green';
    if (n.includes('cyclems')) return stats.max > 40 ? 'red' : 'green';
    if (n.includes('batteryvoltage')) return stats.min < 9 ? 'red' : 'green';
    return 'green';
  };

  const fetchDataForChannel = async (channelId: number) => {
    if (telemetryData[channelId]) return;
    setLoadingChannels(prev => ({ ...prev, [channelId]: true }));
    try {
      const response = await getTelemetryData(parseInt(logId!), channelId);
      setTelemetryData(prev => ({ ...prev, [channelId]: response.data }));
    } catch (err) { console.error(err); } finally { setLoadingChannels(prev => ({ ...prev, [channelId]: false })); }
  };

  useEffect(() => {
    if (!logId) return;
    const fetchInitialData = async () => {
      try {
        const [chRes, sumRes, logsRes] = await Promise.all([
          getLogChannels(parseInt(logId)), 
          getLogSummary(parseInt(logId)), 
          getLogFiles()
        ]);
        setChannels(chRes.data);
        setSummary(sumRes.data);
        const currentLog = logsRes.data.find(l => l.id === parseInt(logId));
        if (currentLog) setLogInfo(currentLog);

        const preSelect = searchParams.get('select');
        const sums: any = sumRes.data;
        const initialSelected: number[] = [];

        chRes.data.forEach(c => {
          const cleanName = c.name.replace('NT:/AdvantageKit/', '/').replace('NT:/', '/');
          if (!WHITELIST_CHANNELS.includes(cleanName)) return;
          const s = (sums.full ? sums.full[c.id] : sums[c.id]) || { count: 0, min: 0, max: 0, avg: 0 };
          if (s && getStatusColor(c.name, s) === 'red') initialSelected.push(c.id);
        });

        if (preSelect) {
          const id = parseInt(preSelect);
          if (!initialSelected.includes(id)) initialSelected.push(id);
        }
        
        setSelectedChannels(initialSelected);
        initialSelected.forEach(id => fetchDataForChannel(id));
      } catch (err) { console.error(err); }
    };
    fetchInitialData();
  }, [logId, searchParams]);

  const channelTree = useMemo(() => {
    const root: TreeNode = { name: 'Root', fullName: '', children: {} };
    
    channels
      .filter(c => {
        const cleanName = c.name.replace('NT:/AdvantageKit/', '/').replace('NT:/', '/');
        return WHITELIST_CHANNELS.includes(cleanName);
      })
      .filter(c => c.name.toLowerCase().includes(searchTerm.toLowerCase()))
      .forEach(c => {
        const cleanName = c.name.replace('NT:/AdvantageKit/', '/').replace('NT:/', '/');
        const parts = (cleanName.startsWith('/') ? cleanName.substring(1) : cleanName).split('/').filter(p => p);
        
        let current = root;
        let path = '';
        parts.forEach((part, idx) => {
          path += '/' + part;
          if (!current.children[part]) {
            current.children[part] = { name: part, fullName: path, children: {} };
          }
          current = current.children[part];
          if (idx === parts.length - 1) {
            current.channel = c;
          }
        });
      });
    return root;
  }, [channels, searchTerm]);

  const selectedSegments = useMemo(() => {
    if (!logInfo) return [];
    const segments = logInfo.segments || [];
    const filtered = segments.filter(s => s.type === filterMode).sort((a, b) => b.start_time - a.start_time);
    const countLimit = lookback === 'All' ? filtered.length : parseInt(lookback);
    return filtered.slice(0, countLimit);
  }, [logInfo, filterMode, lookback]);

  const chartData = useMemo(() => {
    const timeRanges = selectedSegments.map(s => ({ start: s.start_time, end: s.end_time }));
    const datasets = selectedChannels.filter(id => telemetryData[id]).map((channelId, index) => {
      const channel = channels.find(c => c.id === channelId);
      let data = telemetryData[channelId] || [];
      if (timeRanges.length > 0 && !(lookback === 'All' && filterMode === 'RobotRun')) {
        data = data.filter(d => timeRanges.some(r => d.timestamp >= r.start && d.timestamp <= r.end));
      }
      const colors = ['#ff9800', '#2196f3', '#4caf50', '#f44336', '#9c27b0', '#00bcd4', '#e91e63'];
      const maxVal = data.length > 0 ? Math.max(...data.map(d => d.value)) : 0;
      return {
        label: (channel?.name || `Channel ${channelId}`).replace('NT:/AdvantageKit/', '/').replace('NT:/', '/'),
        data: data.map(d => ({ x: d.timestamp / 1000000, y: d.value })),
        borderColor: colors[index % colors.length],
        backgroundColor: colors[index % colors.length] + '22',
        tension: 0, pointRadius: 0, borderWidth: 2, spanGaps: false, yAxisID: maxVal > 30 ? 'y1' : 'y',
      };
    });
    return { datasets };
  }, [selectedChannels, telemetryData, channels, selectedSegments, lookback, filterMode]);

  const renderTree = (node: TreeNode, depth = 0) => {
    const sortedChildren = Object.values(node.children).sort((a,b) => a.name.localeCompare(b.name));
    
    if (node.channel) {
      const c = node.channel;
      return (
        <ListItem key={c.id} disablePadding sx={{ ml: depth * 1.5 }}>
          <ListItemButton dense onClick={() => { setSelectedChannels(prev => prev.includes(c.id) ? prev.filter(id => id !== c.id) : [...prev, c.id]); fetchDataForChannel(c.id); }} sx={{ py: 0.2 }}>
            <ListItemIcon sx={{ minWidth: 28 }}><Checkbox checked={selectedChannels.includes(c.id)} size="small" sx={{ color: '#ff9800', '&.Mui-checked': { color: '#ff9800' }, p: 0.5 }} /></ListItemIcon>
            <ListItemText primary={node.name} primaryTypographyProps={{ sx: { fontSize: '0.7rem', fontFamily: 'monospace', color: '#ddd' } }} />
            {loadingChannels[c.id] && <CircularProgress size={10} sx={{ color: '#ff9800', ml: 1 }} />}
          </ListItemButton>
        </ListItem>
      );
    }

    if (depth === 0) {
      return sortedChildren.map(child => renderTree(child, depth + 1));
    }

    const isExpanded = depth === 1 || searchTerm.length > 0;

    return (
      <Accordion key={node.fullName} disableGutters elevation={0} defaultExpanded={isExpanded} sx={{ bgcolor: 'transparent', color: '#fff', '&:before': { display: 'none' }, ml: depth > 1 ? 1.5 : 0 }}>
        <AccordionSummary expandIcon={<ExpandMoreIcon sx={{ color: '#666', fontSize: '0.9rem' }} />} sx={{ minHeight: 28, height: 32, px: 1, '& .MuiAccordionSummary-content': { my: 0, alignItems: 'center', gap: 1 } }}>
          <FolderIcon sx={{ fontSize: '0.8rem', color: '#ff9800' }} />
          <Typography sx={{ fontSize: '0.72rem', fontWeight: 'bold', color: '#aaa' }}>{node.name}</Typography>
        </AccordionSummary>
        <AccordionDetails sx={{ p: 0, borderLeft: '1px solid #333', ml: 1.5 }}>
          <List dense disablePadding>
            {sortedChildren.map(child => renderTree(child, depth + 1))}
          </List>
        </AccordionDetails>
      </Accordion>
    );
  };

  return (
    <Box sx={{ bgcolor: '#121212', minHeight: '100vh' }}>
      <AppBar position="sticky" sx={{ bgcolor: '#000000', borderBottom: '1px solid #333' }}>
        <Toolbar variant="dense" sx={{ justifyContent: 'space-between', gap: 2 }}>
          <Box sx={{ display: 'flex', gap: 2, alignItems: 'center' }}>
            <img src="/logo972.jpg" alt="Logo" style={{ height: '32px', borderRadius: '4px' }} />
            <Box><Typography variant="h6" sx={{ fontSize: '1.1rem', fontWeight: 'bold', color: '#ff9800' }}>Monitor Plots</Typography></Box>
          </Box>

          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, bgcolor: 'rgba(255,255,255,0.05)', px: 2, py: 0.5, borderRadius: 1, border: '1px solid #333' }}>
            <Typography variant="caption" sx={{ fontWeight: 'bold', color: '#fff' }}>FILTER:</Typography>
            <Select value={filterMode} onChange={(e) => setFilterMode(e.target.value as any)} size="small" sx={{ color: '#ff9800', '.MuiOutlinedInput-notchedOutline': { border: 'none' }, fontSize: '0.8rem', fontWeight: 'bold' }}>
              <MenuItem value="RobotRun">Robot Run</MenuItem>
              <MenuItem value="Match">Official Match</MenuItem>
            </Select>
            <Select value={lookback} onChange={(e) => setLookback(e.target.value)} size="small" sx={{ color: '#ff9800', '.MuiOutlinedInput-notchedOutline': { border: 'none' }, fontSize: '0.8rem', fontWeight: 'bold' }}>
              {['1','2','4','5','10','All'].map(v => <MenuItem key={v} value={v}>{v === 'All' ? 'All' : `Last ${v}`}</MenuItem>)}
            </Select>
          </Box>

          <Box sx={{ display: 'flex', alignItems: 'center' }}>
            <Link to="/" style={{ textDecoration: 'none', display: 'flex' }}><Button size="small" sx={{ color: '#fff', minWidth: 40, '&:hover': { color: '#ff9800' } }} title="Home"><HomeIcon /></Button></Link>
            <Link to={`/status/${logId}`} style={{ textDecoration: 'none' }}><Button sx={{ color: '#fff', '&:hover': { color: '#ff9800' } }}>Status Map</Button></Link>
          </Box>
        </Toolbar>
      </AppBar>

      <Container maxWidth="xl" sx={{ mt: 2 }}>
        <Grid container spacing={2}>
          <Grid size={{ xs: 12, md: 3 }}>
            <Paper sx={{ p: 1.5, height: '88vh', display: 'flex', flexDirection: 'column', bgcolor: '#1e1e1e', color: '#fff', border: '1px solid #333' }}>
              <TextField 
                size="small" fullWidth placeholder="Search attributes..." value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)}
                sx={{ mb: 2, bgcolor: '#000', borderRadius: 1, input: { color: '#fff', fontSize: '0.8rem' } }}
                InputProps={{ startAdornment: (<InputAdornment position="start"><SearchIcon sx={{ color: '#666', fontSize: '1.1rem' }} /></InputAdornment>) }}
              />
              <Box sx={{ flexGrow: 1, overflow: 'auto' }}>
                {renderTree(channelTree)}
              </Box>
              <Box sx={{ pt: 1, borderTop: '1px solid #333', mt: 1, display: 'flex', justifyContent: 'space-between' }}>
                <Typography variant="caption" sx={{ color: '#666' }}>{selectedChannels.length} selected</Typography>
                <Button size="small" onClick={() => setSelectedChannels([])} sx={{ color: '#ff9800', fontSize: '0.65rem' }}>Clear All</Button>
              </Box>
            </Paper>
          </Grid>
          <Grid size={{ xs: 12, md: 9 }}>
            <Paper sx={{ p: 2, height: '88vh', bgcolor: '#1e1e1e', border: '1px solid #333' }}>
              {selectedChannels.length > 0 ? (
                <Line 
                  data={chartData} 
                  options={{ 
                    responsive: true, maintainAspectRatio: false, animation: false as any, 
                    scales: { 
                      x: { type: 'linear', grid: { color: '#222' }, ticks: { color: '#888', fontSize: 10 }, title: { display: true, text: 'Time (s)', color: '#ff9800' } }, 
                      y: { grid: { color: '#222' }, ticks: { color: '#888' } }, 
                      y1: { position: 'right', display: true, grid: { drawOnChartArea: false }, ticks: { color: '#888' } } 
                    }, 
                    plugins: { legend: { position: 'top', labels: { color: '#fff', boxWidth: 12, font: { size: 10 } } } } 
                  }} 
                />
              ) : (
                <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100%' }}>
                  <Typography sx={{ color: '#555' }}>Search and select sensors to visualize</Typography>
                </Box>
              )}
            </Paper>
          </Grid>
        </Grid>
      </Container>

      <Zoom in={trigger}><Fab onClick={scrollToTop} size="small" sx={{ position: 'fixed', bottom: 24, right: 24, bgcolor: '#ff9800', color: '#000', '&:hover': { bgcolor: '#e68a00' } }}><KeyboardArrowUpIcon /></Fab></Zoom>
    </Box>
  );
};

export default DashboardPage;
