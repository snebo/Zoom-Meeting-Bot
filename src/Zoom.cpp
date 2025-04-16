#include "Zoom.h"
#include "Config.h"
#include <string>
#include <iostream>

SDKError Zoom::config(int ac, char** av) {
    auto status = m_config.read(ac, av);
    if (status) {
        Log::error("failed to read configuration");
        return SDKERR_INTERNAL_ERROR;
    }

    return SDKERR_SUCCESS;
}

class MeetingChatEvent : public IMeetingChatCtrlEvent {
public:
    Zoom* zoomInstance;

    MeetingChatEvent(Zoom* instance) : zoomInstance(instance) {}

    void onChatMsgNotification(IChatMsgInfo* chatMsg, const zchar_t* content = nullptr) override {
        if (!chatMsg || !zoomInstance || !content) return;

        std::string msg(content);
        std::transform(msg.begin(), msg.end(), msg.begin(), ::tolower);

        std::cout << "📩 Received chat: " << msg << std::endl;

        if (msg.find("yes") != std::string::npos || msg.find("i consent") != std::string::npos) {
            unsigned int senderId = chatMsg->GetSenderUserId();
            std::cout << "✅ Consent received from user ID: " << senderId << std::endl;
            zoomInstance->startRawRecording();
        }
    }


    // Other event overrides (empty implementations)
    void onChatStatusChangedNotification(ChatStatus*) override {}
    void onChatMsgDeleteNotification(const zchar_t*, SDKChatMessageDeleteType) override {}
    void onShareMeetingChatStatusChanged(bool) override {}
    void onFileSendStart(ISDKFileSender*) override {}
    void onFileReceived(ISDKFileReceiver*) override {}
    void onFileTransferProgress(SDKFileTransferInfo*) override {}
};


SDKError Zoom::init() { 
    InitParam initParam;

    auto host = m_config.zoomHost().c_str();

    initParam.strWebDomain = host;
    initParam.strSupportUrl = host;

    initParam.emLanguageID = LANGUAGE_English;

    initParam.enableLogByDefault = true;
    initParam.enableGenerateDump = true;

    auto err = InitSDK(initParam);
    if (hasError(err)) {
        Log::error("InitSDK failed");
        return err;
    }

    // First create services
    err = createServices();
    if (hasError(err)) {
        Log::error("Failed to create services");
        return err;
    }
    
    // Now we can safely access m_meetingService
    if (m_meetingService) {
        auto recordingCtrl = m_meetingService->GetMeetingRecordingController();
        if (recordingCtrl) {
            recordingCtrl->SetEvent(this);
        }
    }

    if (m_meetingService) {
        m_participantsCtl = m_meetingService->GetMeetingParticipantsController();
        if (m_participantsCtl) {
            m_participantsCtl->Add_CB(this);  // ✅ Register event callbacks
        }

        m_chatController = m_meetingService->GetMeetingChatController();
    }
    
    return SDKERR_SUCCESS;
}


SDKError Zoom::createServices() {
    auto err = CreateMeetingService(&m_meetingService);
    if (hasError(err)) return err;

    err = CreateSettingService(&m_settingService);
    if (hasError(err)) return err;

    auto meetingServiceEvent = new MeetingServiceEvent();
    meetingServiceEvent->setOnMeetingJoin(onJoin);

    err = m_meetingService->SetEvent(meetingServiceEvent);
    if (hasError(err)) return err;

    // Initialize the chat controller if meeting service is available
    if (m_meetingService) {
        m_participantsCtl = m_meetingService->GetMeetingParticipantsController();
        if (m_participantsCtl) {
            m_participantsCtl->SetEvent(this);  // ✅ This is the correct call
        }

        m_chatController = m_meetingService->GetMeetingChatController();
    }


    return CreateAuthService(&m_authService);
}

SDKError Zoom::auth() {
    SDKError err{SDKERR_UNINITIALIZE};

    auto id = m_config.clientId();
    auto secret = m_config.clientSecret();

    if (id.empty()) {
        Log::error("Client ID cannot be blank");
        return err;
    }


    if (secret.empty()) {
        Log::error("Client Secret cannot be blank");
        return err;
    }

    err = m_authService->SetEvent(new AuthServiceEvent(onAuth));
    if (hasError(err)) return err;

    generateJWT(m_config.clientId(), m_config.clientSecret());

    AuthContext ctx;
    ctx.jwt_token =  m_jwt.c_str();

    std::string token = m_config.oAuthtoken();
    if (!token.empty()) {
        Log::success("✅ Retrieved local recording token!");
        std::cout << "✅ Retrieved local recording token!" << std::endl;
    } else {
        Log::error("⚠️ Failed to retrieve local recording token!");
        std::cout << "⚠️ Failed to retrieve local recording token!" << std::endl;
    }

    return m_authService->SDKAuth(ctx);
}

void Zoom::generateJWT(const string& key, const string& secret) {

    m_iat = std::chrono::system_clock::now();
    m_exp = m_iat + std::chrono::hours{24};

    m_jwt = jwt::create()
            .set_type("JWT")
            .set_issued_at(m_iat)
            .set_expires_at(m_exp)
            .set_payload_claim("appKey", claim(key))
            .set_payload_claim("tokenExp", claim(m_exp))
            .sign(algorithm::hs256{secret});
}

SDKError Zoom::join() {
    SDKError err{SDKERR_UNINITIALIZE};

    auto mid = m_config.meetingId();
    auto password = m_config.password();
    auto displayName = m_config.displayName();
    auto localRecordingToken = m_config.oAuthtoken();


    if (mid.empty()) {
        Log::error("Meeting ID cannot be blank");
        return err;
    }

    if (password.empty()) {
        Log::error("Meeting Password cannot be blank");
        return err;
    }

    if (displayName.empty()) {
        Log::error("Display Name cannot be blank");
        return err;
    }

    auto meetingNumber = stoull(mid);
    auto userName = displayName.c_str();
    auto psw = password.c_str();

    JoinParam joinParam;
    joinParam.userType = ZOOM_SDK_NAMESPACE::SDK_UT_WITHOUT_LOGIN;

    JoinParam4WithoutLogin& param = joinParam.param.withoutloginuserJoin;

    param.meetingNumber = meetingNumber;
    param.userName = userName;
    param.psw = psw;
    param.vanityID = nullptr;
    param.customer_key = nullptr;
    param.webinarToken = nullptr;
    param.isVideoOff = false;
    param.isAudioOff = false;

    if (!m_config.zak().empty()) {
        Log::success("used ZAK token");
        param.userZAK = m_config.zak().c_str();
    }

    if (!m_config.joinToken().empty()) {
        Log::success("used App Privilege token");
        param.app_privilege_token = m_config.joinToken().c_str();
    }

    if (m_config.useRawAudio()) {
        auto* audioSettings = m_settingService->GetAudioSettings();
        if (!audioSettings) return SDKERR_INTERNAL_ERROR;

        audioSettings->EnableAutoJoinAudio(true);
    }

    return m_meetingService->Join(joinParam);
}

SDKError Zoom::start() {
    SDKError err;

    StartParam startParam;
    startParam.userType = SDK_UT_NORMALUSER;

    StartParam4NormalUser  normalUser;
    normalUser.vanityID = nullptr;
    normalUser.customer_key = nullptr;
    normalUser.isAudioOff = false;
    normalUser.isVideoOff = false;

    err = m_meetingService->Start(startParam);
    hasError(err, "start meeting");

    return err;
}

SDKError Zoom::leave() {
    if (!m_meetingService) 
        return SDKERR_UNINITIALIZE;

    auto status = m_meetingService->GetMeetingStatus();
    if (status == MEETING_STATUS_IDLE)
        return SDKERR_WRONG_USAGE;

    return  m_meetingService->Leave(LEAVE_MEETING);
}

SDKError Zoom::clean() {
    if (m_meetingService)
        DestroyMeetingService(m_meetingService);

    if (m_settingService)
        DestroySettingService(m_settingService);

    if (m_authService)
        DestroyAuthService(m_authService);

    if (m_audioHelper)
        m_audioHelper->unSubscribe();

    if (m_videoHelper)
        m_videoHelper->unSubscribe();

    delete m_renderDelegate;
    return CleanUPSDK();
}

SDKError Zoom::startRawRecording() {
    auto recCtl = m_meetingService->GetMeetingRecordingController();

    if (m_recordingStarted) {
        Log::info("Recording already started. Skipping duplicate trigger.");
        return SDKERR_SUCCESS;
    }
    m_recordingStarted = true;

    SDKError err = recCtl->CanStartRawRecording();

    if (hasError(err)) {
        Log::info("requesting local recording privilege");
        return recCtl->RequestLocalRecordingPrivilege();
    }

    err = recCtl->StartRawRecording();
    if (hasError(err, "start raw recording"))
        return err;

    if (m_config.useRawVideo()) {
        if (!m_renderDelegate) {
            m_renderDelegate = new ZoomSDKRendererDelegate();
            m_videoSource = new ZoomSDKVideoSource();
        }

        err = createRenderer(&m_videoHelper, m_renderDelegate);
        if (hasError(err, "create raw video renderer"))
            return err;

        m_renderDelegate->setDir(m_config.videoDir());
        m_renderDelegate->setFilename(m_config.videoFile());
        
        auto participantCtl = m_meetingService->GetMeetingParticipantsController();
        auto uid = participantCtl->GetParticipantsList()->GetItem(0);

        m_videoHelper->setRawDataResolution(ZoomSDKResolution_720P);
        err = m_videoHelper->subscribe(uid, RAW_DATA_TYPE_VIDEO);
        if (hasError(err, "subscribe to raw video"))
            return err;

    }

    if (m_config.useRawAudio()) {
        m_audioHelper = GetAudioRawdataHelper();
        if (!m_audioHelper)
            return SDKERR_UNINITIALIZE;

        if (!m_audioSource) {
            auto mixedAudio = !m_config.separateParticipantAudio();
            auto transcribe = m_config.transcribe();

            m_audioSource = new ZoomSDKAudioRawDataDelegate(mixedAudio, transcribe);
            m_audioSource->setDir(m_config.audioDir());
            m_audioSource->setFilename(m_config.audioFile());
        }

        err = m_audioHelper->subscribe(m_audioSource);
        if (hasError(err, "subscribe to raw audio"))
            return err;
    }

    return SDKERR_SUCCESS;
}

SDKError Zoom::stopRawRecording() {
    auto recCtrl = m_meetingService->GetMeetingRecordingController();
    auto err = recCtrl->StopRawRecording();
    hasError(err, "stop raw recording");

    return err;
}

//function to send chat to user
SDKError Zoom::SendChatToUser(unsigned int receiverUserID, wchar_t* content) {
    if (!m_chatController) {
        std::cerr << "Chat controller is null" << std::endl;
        return SDKERR_UNINITIALIZE;
    }
    
    // Get the chat message builder
    IChatMsgInfoBuilder* chatMsgBuilder = m_chatController->GetChatMessageBuilder();
    if (!chatMsgBuilder) {
        std::cerr << "Failed to get chat message builder" << std::endl;
        return SDKERR_UNINITIALIZE;
    }
    
    // Convert wchar_t* to char* (zchar_t*)
    size_t contentLength = wcslen(content);
    
    // Allocate buffer for multibyte string
    char* mbContent = new char[contentLength * 4 + 1];
    memset(mbContent, 0, contentLength * 4 + 1); // Initialize memory
    
    // Convert from wide char to multibyte
    #ifdef _WIN32
        int result = WideCharToMultiByte(CP_UTF8, 0, content, -1, mbContent, contentLength * 4, NULL, NULL);
        if (result == 0) {
            std::cerr << "Failed to convert string encoding" << std::endl;
            delete[] mbContent;
            return SDKERR_UNKNOWN;
        }
    #else
        size_t result = wcstombs(mbContent, content, contentLength * 4);
        if (result == (size_t)-1) {
            std::cerr << "Failed to convert string encoding" << std::endl;
            delete[] mbContent;
            return SDKERR_UNKNOWN;
        }
    #endif
    
    // Build the chat message
    chatMsgBuilder->SetContent(mbContent);
    chatMsgBuilder->SetReceiver(receiverUserID);
    chatMsgBuilder->SetMessageType(SDKChatMessageType_To_Individual);
    
    // Create the message
    IChatMsgInfo* chatMsg = chatMsgBuilder->Build();
    
    // Free our temporary buffer now that the builder has copied it
    delete[] mbContent;
    
    if (!chatMsg) {
        std::cerr << "Failed to build chat message" << std::endl;
        return SDKERR_UNINITIALIZE;
    }
    
    // Send the message
    SDKError err = m_chatController->SendChatMsgTo(chatMsg);
    if (err != SDKERR_SUCCESS) {
        std::cerr << "Failed to send chat message to user => " << receiverUserID << " error: " << err << std::endl;
    } else {
        std::cout << "Chat message sent to user => " << receiverUserID << std::endl;
    }
    
    // DO NOT delete chatMsg - the SDK likely owns this object after SendChatMsgTo
    // The SDK should manage this memory internally
    
    return err;
}

bool Zoom::isMeetingStart() {
    return m_config.isMeetingStart();
}


bool Zoom::hasError(const SDKError e, const string& action) {
    auto isError = e != SDKERR_SUCCESS;

    if(!action.empty()) {
        if (isError) {
            stringstream ss;
            ss << "failed to " << action << " with status " << e;
            Log::error(ss.str());
        } else {
            Log::success(action);
        }
    }
    return isError;
}

void Zoom::onRecordingStatus(ZOOMSDK::RecordingStatus status) {}
void Zoom::onCloudRecordingStatus(ZOOMSDK::RecordingStatus status) {}

void Zoom::onRecordPrivilegeChanged(bool bCanRec) {
     if (bCanRec) {
        std::cout << "Recording permission granted." << std::endl;
        startRawRecording();
    } else {
        std::cout << "Recording permission denied." << std::endl;
        stopRawRecording();
    }
}
void Zoom::onLocalRecordingPrivilegeRequestStatus(ZOOMSDK::RequestLocalRecordingStatus status) {}
void Zoom::onRequestCloudRecordingResponse(ZOOMSDK::RequestStartCloudRecordingStatus status) {}
void Zoom::onLocalRecordingPrivilegeRequested(ZOOMSDK::IRequestLocalRecordingPrivilegeHandler* handler) {
    if (!handler) {
        Log::error("Invalid recording privilege handler received");
        return;
    }
    
    try {
        Log::info("Local recording privilege request received. Auto-approving.");
        
        // Get information about who's requesting
        unsigned int requesterID = handler->GetRequesterId();
        IUserInfo* requesterInfo = nullptr;
        
        if (m_participantsCtl) {
            requesterInfo = m_participantsCtl->GetUserByUserID(requesterID);
            std::string requesterName = requesterInfo ? requesterInfo->GetUserName() : "Unknown user";
            Log::info("Request from: " + requesterName + " (ID: " + std::to_string(requesterID) + ")");
        }
        
        // Approve the request with proper error handling
        SDKError err = handler->GrantLocalRecordingPrivilege();
        if (hasError(err, "grant recording privilege")) {
            Log::error("Failed to grant recording privilege");
        } else {
            Log::success("Recording privilege granted successfully");
        }
    } catch (const std::exception& e) {
        Log::error(std::string("Exception in onLocalRecordingPrivilegeRequested: ") + e.what());
    } catch (...) {
        Log::error("Unknown exception in onLocalRecordingPrivilegeRequested");
    }
}
void Zoom::onStartCloudRecordingRequested(ZOOMSDK::IRequestStartCloudRecordingHandler* handler) {}
void Zoom::onCloudRecordingStorageFull(time_t gracePeriodDate) {}
void Zoom::onEnableAndStartSmartRecordingRequested(ZOOMSDK::IRequestEnableAndStartSmartRecordingHandler* handler) {}
void Zoom::onSmartRecordingEnableActionCallback(ZOOMSDK::ISmartRecordingEnableActionHandler* handler) {}
void Zoom::onTranscodingStatusChanged(ZOOMSDK::TranscodingStatus status, const zchar_t* path) {}

void Zoom::handleConsentAndRecording() {
    if (!m_meetingService) return;

    m_participantsCtl = m_meetingService->GetMeetingParticipantsController();
    if (!m_participantsCtl) return;

    // m_participantsCtl->SetEvent(this);
    if (m_participantsCtl) {
    m_participantsCtl->SetEvent(this);
}


    m_chatController = m_meetingService->GetMeetingChatController();
    if (!m_chatController) return;

    auto* chatListener = new MeetingChatEvent(this);
    m_chatController->SetEvent(chatListener);

    IList<unsigned int>* participants = m_participantsCtl->GetParticipantsList();
    if (!participants) return;

    std::wstring legalNotice = 
        L"This meeting is being recorded by an automated Qlip Bot. "
        L"By remaining in this meeting, you consent to being recorded.";

    std::string botName = m_config.displayName();
    unsigned int botId = 0;

    for (int i = 0; i < participants->GetCount(); ++i) {
        unsigned int pid = participants->GetItem(i);
        IUserInfo* user = m_participantsCtl->GetUserByUserID(pid);
        if (!user) continue;

        std::string username = user->GetUserName();

        if (username == botName) {
            botId = pid;
            continue;
        }

        if (user->IsHost()) continue;

        SendChatToUser(pid, const_cast<wchar_t*>(legalNotice.c_str()));
    }

    auto recCtrl = m_meetingService->GetMeetingRecordingController();
    if (!recCtrl) return;

    recCtrl->SetEvent(this); // Set recording event listener

    SDKError canRecord = recCtrl->CanStartRawRecording();
    if (canRecord == SDKERR_SUCCESS) {
        Log::success("Bot already has recording permission.");
        startRawRecording();
        return;
    }

    if (IsHostOrCohost(botId)) {
        Log::info("Bot is host/co-host. Skipping permission request.");
        recCtrl->AllowLocalRecording(botId);
        startRawRecording();
    } else {
        Log::info("Requesting recording permission from host...");
        recCtrl->RequestLocalRecordingPrivilege();
    }

    ShowRecordingConsent();

    std::thread([this]() {
        std::this_thread::sleep_for(std::chrono::seconds(30));
        std::cout << "⚠️ No replies received. Starting recording anyway (fallback)." << std::endl;
        startRawRecording();
    }).detach();
}

bool Zoom::IsHostOrCohost(unsigned int userId) {
    if (!m_participantsCtl || !m_meetingService) return false;

    IUserInfo* userInfo = m_participantsCtl->GetUserByUserID(userId);
    if (!userInfo) return false;

    // If user is host, return true
    if (userInfo->IsHost()) return true;

    // If not host, check if recording is allowed
    auto recCtrl = m_meetingService->GetMeetingRecordingController();
    if (!recCtrl) return false;

    SDKError canRecord = recCtrl->CanStartRawRecording();
    return canRecord == SDKERR_SUCCESS;
}

void Zoom::ShowRecordingConsent() {
#ifdef _WIN32
    if (m_consentShown || !m_meetingService) return;

    IMeetingUIController* ui = m_meetingService->GetUIController();
    if (ui && !hasError(ui->ShowRecordingIndicator(true))) {
        Log::success("Recording indicator shown.");
        m_consentShown = true;
    }
#else
    Log::info("ShowRecordingConsent is not supported on this platform.");
#endif
}

void Zoom::onUserJoin(IList<unsigned int>* lstUserID, const zchar_t* /*strUserList*/) {
    if (!lstUserID || !m_participantsCtl || !m_chatController) return;

    std::wstring legalNotice = 
        L"This meeting is being recorded by an automated Qlip Bot. "
        L"By remaining in this meeting, you consent to being recorded.";

    std::string botName = m_config.displayName();

    for (int i = 0; i < lstUserID->GetCount(); ++i) {
        unsigned int pid = lstUserID->GetItem(i);

        if (m_notifiedUsers.count(pid)) continue;

        IUserInfo* user = m_participantsCtl->GetUserByUserID(pid);
        if (!user) continue;

        std::string username = user->GetUserName();
        if (username == botName || user->IsHost()) continue;

        SDKError err = SendChatToUser(pid, const_cast<wchar_t*>(legalNotice.c_str()));
        if (err == SDKERR_SUCCESS) {
            m_notifiedUsers.insert(pid);
        }
    }
}



void Zoom::SendConsentToUser(unsigned int userId) {
    if (!m_participantsCtl) return;

    IUserInfo* user = m_participantsCtl->GetUserByUserID(userId);
    if (!user) return;

    std::string username = user->GetUserName();

    if (username == m_config.displayName()) return;  // Skip the bot itself
    if (user->IsHost()) return;  // Optional: skip host

    std::wstring message = 
        L"This meeting is being recorded by Qlip.\n"
        L"Reply with 'yes' or 'I consent' to give your consent.\n"
        L"By remaining in this meeting, you consent to being recorded.";

    SendChatToUser(userId, const_cast<wchar_t*>(message.c_str()));
}

// inheritance from participant controller
void Zoom::onUserLeft(IList<unsigned int>*, const zchar_t*) {}
void Zoom::onHostChangeNotification(unsigned int) {}
void Zoom::onLowOrRaiseHandStatusChanged(bool, unsigned int) {}
void Zoom::onUserNamesChanged(IList<unsigned int>*) {}
void Zoom::onCoHostChangeNotification(unsigned int, bool) {}
void Zoom::onInvalidReclaimHostkey() {}
void Zoom::onAllHandsLowered() {}
void Zoom::onLocalRecordingStatusChanged(unsigned int, ZOOMSDK::RecordingStatus) {}
void Zoom::onAllowParticipantsRenameNotification(bool) {}
void Zoom::onAllowParticipantsUnmuteSelfNotification(bool) {}
void Zoom::onAllowParticipantsStartVideoNotification(bool) {}
void Zoom::onAllowParticipantsShareWhiteBoardNotification(bool) {}
void Zoom::onRequestLocalRecordingPrivilegeChanged(ZOOMSDK::LocalRecordingRequestPrivilegeStatus) {}
void Zoom::onAllowParticipantsRequestCloudRecording(bool) {}
void Zoom::onInMeetingUserAvatarPathUpdated(unsigned int) {}
void Zoom::onParticipantProfilePictureStatusChange(bool) {}
void Zoom::onFocusModeStateChanged(bool) {}
void Zoom::onFocusModeShareTypeChanged(ZOOMSDK::FocusModeShareType) {}
void Zoom::onRobotRelationChanged(unsigned int) {}
void Zoom::onVirtualNameTagStatusChanged(bool, unsigned int) {}
void Zoom::onVirtualNameTagRosterInfoUpdated(unsigned int) {}