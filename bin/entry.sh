#!/usr/bin/env bash

# Exit immediately if a command exits with a non-zero status
set -e

# directory for CMake output
BUILD=build

# directory for application output
mkdir -p out

# Show the CMake process
set -x 

setup-pulseaudio() {
  # Enable dbus
  if [[ ! -d /var/run/dbus ]]; then
    mkdir -p /var/run/dbus
    dbus-uuidgen > /var/lib/dbus/machine-id
    dbus-daemon --config-file=/usr/share/dbus-1/system.conf --print-address
  fi

  usermod -G pulse-access,audio root

  # Cleanup to be "stateless" on startup
  rm -rf /var/run/pulse /var/lib/pulse /root/.config/pulse/
  mkdir -p ~/.config/pulse/ && cp -r /etc/pulse/* "$_"

  pulseaudio -D --exit-idle-time=-1 --system --disallow-exit

  # Create a virtual speaker output
  pactl load-module module-null-sink sink_name=SpeakerOutput
  pactl set-default-sink SpeakerOutput
  pactl set-default-source SpeakerOutput.monitor

  # Make config file
  echo -e "[General]\nsystem.audio.type=default" > ~/.config/zoomus.conf
}

build() {
  # Ensure GCC 12 is used
  export CC=/usr/bin/gcc-12
  export CXX=/usr/bin/g++-12
  update-alternatives --set gcc /usr/bin/gcc-12
  update-alternatives --set g++ /usr/bin/g++-12

  # Check if dir exists but does not contain cmake files
  if [[ -d "$BUILD" && ! -f "$BUILD/Makefile" ]]; then
    echo "Build directory exists but is incomplete. Removing and reconfiguring..."
    rm -rf "$BUILD"
  fi

  # Check compiler versions
  echo "Using GCC: $(gcc --version | head -n 1)"
  echo "Using G++: $(g++ --version | head -n 1)"

  # Configure CMake if this is the first run
  [[ ! -d "$BUILD" ]] && {
    echo "Configuring CMake..."
    cmake -B "$BUILD" -S . --preset debug || exit;
    npm --prefix=client install
  }

  # Rename the shared library
  LIB="lib/zoomsdk/libmeetingsdk.so"
  [[ ! -f "${LIB}.1" ]] && cp "$LIB"{,.1}

  # Set up and start PulseAudio
  setup-pulseaudio &> /dev/null || exit;

  # Build the Source Code
  cmake --build "$BUILD"

   # ADDED: Explicitly ensure the binary is executable
  BINARY="./$BUILD/zoomsdk"
  if [[ ! -x "$BINARY" ]]; then
    echo "Making $BINARY executable"
    chmod +x "$BINARY"
  fi
}

run() {
   # Add error handling
    if [[ ! -x ./"$BUILD"/zoomsdk ]]; then
        echo "Error: zoomsdk binary is not executable"
        exit 1
    fi
    exec ./"$BUILD"/zoomsdk
}

build && run;

exit $?