import csv
import os

def categorize_manifest():
    input_file = 'robot_telemetry_manifest_v2.csv'
    output_file = 'robot_telemetry_manifest_v3.csv'
    
    if not os.path.exists(input_file):
        print(f"Error: {input_file} not found")
        return

    # Keywords for Severity
    FAULT_KEYWORDS = ['fault', 'error', 'emergencystop', 'brownedout', 'offcount', 'disconnected', 'fail', 'sticky']
    WARNING_KEYWORDS = ['warning', 'utilization', 'current', 'voltage', 'retry', 'latency', 'cyclems', 'codems', 'temp', 'over', 'under', 'limit', 'transmit', 'receive', 'txfull']
    
    # Keywords for general health that should always be displayed
    HEALTH_KEYWORDS = ['battery', 'connected', 'active', 'valid', 'status', 'health', 'heartbeat']

    manifest_v3 = []
    
    with open(input_file, 'r') as f:
        reader = csv.DictReader(f)
        for row in reader:
            name = row['Attribute Name'].lower()
            
            # 1. Determine Severity
            severity = 'Functional'
            if any(k in name for k in FAULT_KEYWORDS):
                severity = 'Fault'
            elif any(k in name for k in WARNING_KEYWORDS):
                severity = 'Warning'
            
            # 2. Determine Visibility
            # Display: Warning, Fault, or General Health
            # Hide: Functional values useful for debugging (Positions, Velocities, etc)
            # Remove: Remaining (Internal metadata, schemas, etc - though v2 already removed many)
            
            visibility = 'Hide' # Default for most telemetry
            
            if severity in ['Warning', 'Fault']:
                visibility = 'Display'
            elif any(k in name for k in HEALTH_KEYWORDS):
                visibility = 'Display'
            
            # Additional logic: strictly functional variables like Positions/Velocities/Setpoints should stay 'Hide'
            if any(k in name for k in ['position', 'velocity', 'setpoint', 'angle', 'pose', 'x', 'y', 'z', 'rotation']):
                if severity == 'Functional':
                    visibility = 'Hide'

            # Logic for 'Remove'
            # If it's a string or schema-related or strictly internal metadata
            if any(k in name for k in ['.schema', 'hostname', 'version', 'type', 'joystick']):
                visibility = 'Remove'

            row['Severity Category'] = severity
            row['Visibility Category'] = visibility
            manifest_v3.append(row)

    # Save to CSV
    fieldnames = ['Subsystem', 'Attribute Name', 'Source Channel', 'Data Type', 'Severity Category', 'Visibility Category']
    with open(output_file, 'w', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(manifest_v3)

    print(f"Generated {output_file} with {len(manifest_v3)} attributes.")

if __name__ == "__main__":
    categorize_manifest()
