FROM ubuntu:22.04 AS base

SHELL ["/bin/bash", "-c"]

ENV project=meeting-sdk-linux-sample
ENV cwd=/tmp/$project

WORKDIR $cwd

ARG DEBIAN_FRONTEND=noninteractive

#  Install Dependencies
RUN apt-get update  \
    && apt-get install -y \
    build-essential \
    ca-certificates \
    cmake \
    curl \
    gdb \
    git \
    gfortran \
    libopencv-dev \
    libdbus-1-3 \
    libgbm1 \
    libgl1-mesa-glx \
    libglib2.0-0 \
    libglib2.0-dev \
    libssl-dev \
    libx11-dev \
    libx11-xcb1 \
    libxcb-image0 \
    libxcb-keysyms1 \
    libxcb-randr0 \
    libxcb-shape0 \
    libxcb-shm0 \
    libxcb-xfixes0 \
    libxcb-xtest0 \
    libgl1-mesa-dri \
    libxfixes3 \
    linux-libc-dev \
    libxext-dev \
    libcurl4-openssl-dev \
    pkgconf \
    tar \
    unzip \
    zip
    
# Install make
RUN apt-get clean && rm -rf /var/lib/apt/lists/* && apt-get update && \
    apt-get install -y make

# Install ALSA
RUN apt-get install -y libasound2 libasound2-plugins alsa alsa-utils alsa-oss

# Install Pulseaudio
RUN apt-get install -y pulseaudio pulseaudio-utils

FROM base AS deps

RUN apt update && apt install -y gcc-12 g++-12
RUN update-alternatives --install /usr/bin/gcc gcc /usr/bin/gcc-12 100 \
    && update-alternatives --install /usr/bin/g++ g++ /usr/bin/g++-12 100

# Install CMake manually
RUN curl -fsSL -o cmake-linux-x86_64.sh https://github.com/Kitware/CMake/releases/download/v3.30.1/cmake-3.30.1-linux-x86_64.sh \
    && chmod +x cmake-linux-x86_64.sh \
    && ./cmake-linux-x86_64.sh --skip-license --prefix=/usr/local \
    && rm cmake-linux-x86_64.sh

RUN git clone --depth 1 https://github.com/Microsoft/vcpkg.git /opt/vcpkg \
    && cd /opt/vcpkg \
    && ./bootstrap-vcpkg.sh -disableMetrics -useSystemBinaries \
    && ln -s /opt/vcpkg/vcpkg /usr/local/bin/vcpkg \
    && vcpkg install vcpkg-cmake

ENV TINI_VERSION v0.19.0
ADD https://github.com/krallin/tini/releases/download/${TINI_VERSION}/tini /tini
RUN chmod +x /tini

# added this line, because for some reason, i was getting permissions error while trying to run this
RUN chmod +x /tmp/meeting-sdk-linux-sample/build/zoomsdk

WORKDIR /opt

FROM deps AS build

WORKDIR $cwd

COPY ./bin/entry.sh /bin/entry.sh
RUN chmod +x /bin/entry.sh

ENTRYPOINT ["/tini", "--", "./bin/entry.sh"]
