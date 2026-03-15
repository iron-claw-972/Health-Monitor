from wpiutil.log import DataLogReader
from typing import Dict, List, Any
import logging
import os
from collections import deque

# Setup logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Dedicated error log for parsing issues
error_log_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), "parsing_errors.log")
error_file_handler = logging.FileHandler(error_log_path)
error_file_handler.setLevel(logging.WARNING)
error_file_formatter = logging.Formatter('%(asctime)s - %(levelname)s - %(message)s')
error_file_handler.setFormatter(error_file_formatter)

parsing_error_logger = logging.getLogger("parsing_errors")
parsing_error_logger.addHandler(error_file_handler)
parsing_error_logger.setLevel(logging.WARNING)
parsing_error_logger.propagate = False 

class TelemetryDataPoint:
    __slots__ = ['timestamp', 'value']
    def __init__(self, timestamp: int, value: Any):
        self.timestamp = timestamp
        self.value = value

# STRICT WHITELIST - Only these attributes will be parsed and stored
WHITELIST_CHANNELS = {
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
}

def parse_and_extract_all(log_file_path: str, limit: int = 5000, progress_callback=None) -> Dict[str, Any]:
    logger.info(f"Opening DataLogReader for: {log_file_path}")
    if not os.path.exists(log_file_path):
        logger.error(f"Log file path does not exist: {log_file_path}")
        raise FileNotFoundError(f"Log file not found: {log_file_path}")
    
    file_size = os.path.getsize(log_file_path)
    logger.info(f"File size: {file_size} bytes")
    
    try:
        reader = DataLogReader(log_file_path)
    except Exception as e:
        logger.error(f"Failed to initialize DataLogReader: {e}")
        raise ValueError(f"Invalid log file format: {e}")

    channels_meta = {}
    channels_type_cached = {}
    global_stats = {}
    segment_stats = {} 
    all_data = {} 
    segments = [] 
    
    fms_attached = False
    enabled = False
    current_match_start = None
    robot_run_start = None
    fms_channel_id = None
    enabled_channel_id = None
    
    count = 0
    logger.info("Starting record iteration...")
    
    for record in reader:
        count += 1
        if progress_callback and count % 100000 == 0:
            progress_callback(count)
        
        ts = record.getTimestamp()
        if robot_run_start is None: robot_run_start = ts
        
        try:
            if record.isStart():
                d = record.getStartData()
                clean_name = d.name.replace('NT:/AdvantageKit/', '/').replace('NT:/', '/')
                if not clean_name.startswith('/'): clean_name = '/' + clean_name
                
                # Check against whitelist
                if clean_name not in WHITELIST_CHANNELS and clean_name not in ["/DriverStation/FMSAttached", "/DriverStation/Enabled"]:
                    continue
                
                entry_id = d.entry
                c_type = d.type.lower()
                channels_meta[entry_id] = {'name': clean_name, 'type': d.type}
                channels_type_cached[entry_id] = c_type
                
                if clean_name == "/DriverStation/FMSAttached": fms_channel_id = entry_id
                if clean_name == "/DriverStation/Enabled": enabled_channel_id = entry_id
                
                if any(x in c_type for x in ['double', 'float', 'int', 'bool']):
                    global_stats[entry_id] = {'min': float('inf'), 'max': float('-inf'), 'sum': 0.0, 'count': 0}
                    all_data[entry_id] = deque(maxlen=limit)

            elif not record.isControl():
                entry_id = record.getEntry()
                
                if entry_id == fms_channel_id:
                    fms_attached = record.getBoolean()
                if entry_id == enabled_channel_id:
                    new_enabled = record.getBoolean()
                    if fms_attached:
                        if new_enabled and not enabled: 
                            current_match_start = ts
                        elif not new_enabled and enabled and current_match_start: 
                            segments.append({'type': 'Match', 'start_time': current_match_start, 'end_time': ts, 'name': f"Match {len([s for s in segments if s['type']=='Match'])+1}"})
                            current_match_start = None
                    enabled = new_enabled

                if entry_id in all_data:
                    c_type = channels_type_cached[entry_id]
                    val = None
                    try:
                        if 'double' in c_type: val = record.getDouble()
                        elif 'float' in c_type: val = record.getFloat()
                        elif 'int' in c_type: val = record.getInteger()
                        elif 'bool' in c_type: val = 1.0 if record.getBoolean() else 0.0
                    except:
                        try: val = record.getDouble()
                        except:
                            try: val = record.getFloat()
                            except:
                                try: val = float(record.getInteger())
                                except: val = None
                    
                    if val is not None:
                        gs = global_stats[entry_id]
                        if val < gs['min']: gs['min'] = val
                        if val > gs['max']: gs['max'] = val
                        gs['sum'] += float(val)
                        gs['count'] += 1
                        all_data[entry_id].append(TelemetryDataPoint(ts, val))
                        
                        if current_match_start:
                            seg_idx = len(segments) 
                            if seg_idx not in segment_stats: segment_stats[seg_idx] = {}
                            if entry_id not in segment_stats[seg_idx]:
                                segment_stats[seg_idx][entry_id] = {'min': float('inf'), 'max': float('-inf'), 'sum': 0.0, 'count': 0}
                            ss = segment_stats[seg_idx][entry_id]
                            if val < ss['min']: ss['min'] = val
                            if val > ss['max']: ss['max'] = val
                            ss['sum'] += float(val)
                            ss['count'] += 1
                            
        except Exception as e:
            parsing_error_logger.warning(f"Error parsing record {count} at {ts}us: {e}")
            continue

    segments.append({'type': 'RobotRun', 'start_time': robot_run_start, 'end_time': ts, 'name': "Robot Run 1"})
    run_idx = len(segments) - 1
    segment_stats[run_idx] = {}
    for entry_id, gs in global_stats.items():
        segment_stats[run_idx][entry_id] = gs.copy()

    final_summary = {"full": {}, "segments": {}}
    for eid, gs in global_stats.items():
        if gs['count'] > 0:
            final_summary["full"][eid] = {'min': gs['min'], 'max': gs['max'], 'avg': gs['sum']/gs['count'], 'count': gs['count']}
            
    for seg_id, channels in segment_stats.items():
        final_summary["segments"][seg_id] = {}
        for eid, ss in channels.items():
            if ss['count'] > 0:
                final_summary["segments"][seg_id][eid] = {'min': ss['min'], 'max': ss['max'], 'avg': ss['sum']/ss['count'], 'count': ss['count']}

    final_data = {eid: list(points) for eid, points in all_data.items()}

    return {
        'channels': [{'entry_id': k, 'name': v['name'], 'type': v['type']} for k,v in channels_meta.items() if v['name'] in WHITELIST_CHANNELS],
        'summary': final_summary, 
        'data': final_data,
        'segments': segments
    }

def get_channel_data(log_file_path: str, channel_entry_id: int, channel_type: str, limit: int = 5000) -> List[TelemetryDataPoint]:
    return []
