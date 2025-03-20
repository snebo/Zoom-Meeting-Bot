#include "Zoom.h"
#include <curl/curl.h> // to make http request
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

    std::string token = fetchLocalRecordingToken();
    if (!token.empty()) {
        m_config.setLocalRecordingToken(token); // Store token in config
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
    if (!localRecordingToken.empty()){
        Log::success("used local recording token");
        std::cout << "used local recording token" << std::endl;
        param.localRecordingToken = localRecordingToken.c_str();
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

  /*      auto* videoSourceHelper = GetRawdataVideoSourceHelper();
        if (!videoSourceHelper) {
            Log::error("Initializing Video Source Helper");
            return SDKERR_UNINITIALIZE;
        }

        err = videoSourceHelper->setExternalVideoSource(m_videoSource);
        if (hasError(err, "set video source"))
            return err;

        auto* videoSettings = m_settingService->GetVideoSettings();
        videoSettings->EnableAutoTurnOffVideoWhenJoinMeeting(false);

       auto* sender = m_videoSource->getSender();
        SDKError e;
        do {
            Log::info("attempting unmute");
            auto* videoCtl = m_meetingService->GetMeetingVideoController();
            e = videoCtl->UnmuteVideo();
            if (hasError(e, "unmute")) sleep(1);
        } while (hasError(e));*/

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

std::string extractMeetingId(const std::string& joinUrl) {
    size_t lastSlashPos = joinUrl.find_last_of('/');
    if (lastSlashPos != std::string::npos) {
        std::string meetingId = joinUrl.substr(lastSlashPos + 1);

        // find the pos of the ?
        size_t queryPos = meetingId.find('?');  // Changed meetingID to meetingId
        if(queryPos != std::string::npos) {
            meetingId = meetingId.substr(0, queryPos);
        }
        if (meetingId.find(".1") != std::string::npos) {
            //remove trailing .1
            meetingId = meetingId.substr(0, meetingId.find(".1"));
        }
        return meetingId;
    }
    return "";
}

/*** Not using this since it would involve isntallnig curl and maaging headers
 *   There is an sdk method, which is used below
 *   I didn't want to risk breaknig the exisitng build
 */

void Zoom::makeBotCoHost(unsigned int botId) {
    if (!m_meetingService || !m_participantsCtl) {
        Log::error("Cannot make bot co-host: Meeting service or participants controller not initialized");
        std::cerr << "Cannot make bot co-host: Meeting service or participants controller not initialized" << std::endl;
        return;
    }
    try{
        SDKError err = m_participantsCtl->AssignCoHost(botId);
        if (!hasError(err, "make bot co-host")) {
            Log::success("Bot successfully promoted to co-host using SDK");
            std::cout << "Bot successfully promoted to co-host using SDK" << std::endl;
            return;
        }
        // try and use API if co-hosting from sdk fails
        std::string meetingId = !m_config.meetingId().empty() ? 
                        m_config.meetingId() : 
                        extractMeetingId(m_config.joinUrl());

        // Ensure we have an OAuth token
        std::string accessToken = m_config.oAuthtoken();  // Ensure this returns the correct OAuth token
        if (accessToken.empty()) {
            std::cerr << "OAuth token required for API operations" << std::endl;
            return;
        }

        // Validate bot ID
        if (botId == 0) {
            std::cerr << "Invalid bot ID. Cannot promote to co-host." << std::endl;
            return;
        }

        // Prepare API request
        std::string payload = R"({"role": "co-host"})";
        std::string url = "https://api.zoom.us/v2/meetings/" + meetingId + 
                        "/participants/" + std::to_string(botId) + "/role";
        // check the token
        std::cout << "OAuth Token: " << accessToken << std::endl;
        CURL *curl = curl_easy_init();
        if (curl) {
            struct curl_slist *headers = NULL;
            headers = curl_slist_append(headers, "Content-Type: application/json");
            headers = curl_slist_append(headers, ("Authorization: Bearer " + accessToken).c_str());

            curl_easy_setopt(curl, CURLOPT_URL, url.c_str());
            curl_easy_setopt(curl, CURLOPT_HTTPHEADER, headers);
            curl_easy_setopt(curl, CURLOPT_POSTFIELDS, payload.c_str());
            curl_easy_setopt(curl, CURLOPT_CUSTOMREQUEST, "PATCH");  // Ensure PATCH request

            std::string response;
            curl_easy_setopt(curl, CURLOPT_WRITEFUNCTION, 
                [](char *ptr, size_t size, size_t nmemb, void *userdata) -> size_t {
                    std::string *data = static_cast<std::string*>(userdata);
                    if (data) data->append(ptr, size * nmemb);
                    return size * nmemb;
                });
            curl_easy_setopt(curl, CURLOPT_WRITEDATA, &response);

            long http_code = 0;
            CURLcode res = curl_easy_perform(curl);
            curl_easy_getinfo(curl, CURLINFO_RESPONSE_CODE, &http_code);

            if (res != CURLE_OK) {
                std::cerr << "Failed to make bot co-host: " << curl_easy_strerror(res) << std::endl;
            } else if (http_code >= 400) {
                std::cerr << "API error: " << http_code << " Response: " << response << std::endl;
            } else {
                std::cout << "Bot successfully promoted to co-host." << std::endl;
            }

            curl_slist_free_all(headers);
            curl_easy_cleanup(curl);
        }

    }catch (const std::exception& e) {
        Log::error(std::string("Exception in ma'keBotCoHost: ") + e.what());
        std::cerr << "Exception in makeBotCoHost: " << e.what() << std::endl;
    } catch (...) {
        Log::error("Unknown exception in makeBotCoHost");
        std::cerr << "Unknown exception in makeBotCoHost" << std::endl;
    }
    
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

// get the token
std::string Zoom::fetchLocalRecordingToken(){
    std::string meetingId = m_config.meetingId();
    std::string accessToken = m_config.oAuthtoken();

    if(meetingId.empty() || accessToken.empty()) {
        std::cout<< "Missing meetingId or accessToken" << std::endl;
        return "";
    }
    std::string url = "https://api.zoom.us/v2/meetings/" + meetingId + "/recording/local_join_token";
    CURL *curl = curl_easy_init();
    if (!curl) return "";

    std::string response;
    struct curl_slist *headers = NULL;
    headers = curl_slist_append(headers, "Content-Type: application/json");
    headers = curl_slist_append(headers, ("Authorization: Bearer " + accessToken).c_str());

    curl_easy_setopt(curl, CURLOPT_URL, url.c_str());
    curl_easy_setopt(curl, CURLOPT_HTTPHEADER, headers);
    curl_easy_setopt(curl, CURLOPT_WRITEFUNCTION, 
        [](char *ptr, size_t size, size_t nmemb, void *userdata) -> size_t {
            std::string *data = static_cast<std::string*>(userdata);
            data->append(ptr, size * nmemb);
            return size * nmemb;
        });
    curl_easy_setopt(curl, CURLOPT_WRITEDATA, &response);
    
    CURLcode res = curl_easy_perform(curl);
    long http_code = 0;
    curl_easy_getinfo(curl, CURLINFO_RESPONSE_CODE, &http_code);
    
    curl_slist_free_all(headers);
    curl_easy_cleanup(curl);

    if (res != CURLE_OK || http_code >= 400) {
        Log::error("Failed to fetch local recording token!");
        return "";
    }

    // Parse JSON response (assuming you have a JSON parser)
    return extractJsonValue(response, "local_recording_join_token");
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