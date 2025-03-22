#ifndef MEETING_SDK_LINUX_SAMPLE_ZOOM_H
#define MEETING_SDK_LINUX_SAMPLE_ZOOM_H

#include <iostream>
#include <chrono>
#include <string>
#include <sstream>
#include <memory>

#include <jwt-cpp/jwt.h>

#include "Config.h"
#include "util/Singleton.h"
#include "util/Log.h"

#include "zoom_sdk.h"
#include "rawdata/zoom_rawdata_api.h"
#include "rawdata/rawdata_renderer_interface.h"

#include "meeting_service_components/meeting_audio_interface.h"
#include "meeting_service_components/meeting_participants_ctrl_interface.h"
#include "meeting_service_components/meeting_video_interface.h"
#include "setting_service_interface.h"

#include "events/AuthServiceEvent.h"
#include "events/MeetingServiceEvent.h"
#include "events/MeetingReminderEvent.h"
#include "events/MeetingRecordingCtrlEvent.h"

#include "raw_record/ZoomSDKRendererDelegate.h"
#include "raw_record/ZoomSDKAudioRawDataDelegate.h"

#include "raw_send/ZoomSDKVideoSource.h"

using namespace std;
using namespace jwt;
using namespace ZOOMSDK;

typedef chrono::time_point<chrono::system_clock> time_point;

class Zoom : public Singleton<Zoom>, public ZOOMSDK::IMeetingRecordingCtrlEvent
{
    friend class Singleton<Zoom>;

    Config m_config;
    string m_jwt;
    time_point m_iat;
    time_point m_exp;

    IMeetingService *m_meetingService = nullptr;
    IMeetingParticipantsController *m_participantsCtl = nullptr;
    ISettingService *m_settingService = nullptr;
    IAuthService *m_authService = nullptr;

    IZoomSDKRenderer *m_videoHelper = nullptr;
    ZoomSDKRendererDelegate *m_renderDelegate = nullptr;

    IZoomSDKAudioRawDataHelper *m_audioHelper = nullptr;
    ZoomSDKAudioRawDataDelegate *m_audioSource = nullptr;

    ZoomSDKVideoSource *m_videoSource = nullptr;


    // support import of imeetingrecorder
     void onRecordingStatus(ZOOMSDK::RecordingStatus status) override;
    void onCloudRecordingStatus(ZOOMSDK::RecordingStatus status) override;
    void onRecordPrivilegeChanged(bool bCanRec) override;
    void onLocalRecordingPrivilegeRequestStatus(ZOOMSDK::RequestLocalRecordingStatus status) override;
    void onRequestCloudRecordingResponse(ZOOMSDK::RequestStartCloudRecordingStatus status) override;
    void onLocalRecordingPrivilegeRequested(ZOOMSDK::IRequestLocalRecordingPrivilegeHandler* handler) override;
    void onStartCloudRecordingRequested(ZOOMSDK::IRequestStartCloudRecordingHandler* handler) override;
    void onCloudRecordingStorageFull(time_t gracePeriodDate) override;
    void onEnableAndStartSmartRecordingRequested(ZOOMSDK::IRequestEnableAndStartSmartRecordingHandler* handler) override;
    void onSmartRecordingEnableActionCallback(ZOOMSDK::ISmartRecordingEnableActionHandler* handler) override;
    void onTranscodingStatusChanged(ZOOMSDK::TranscodingStatus status, const zchar_t* path) override;

    SDKError createServices();
    void generateJWT(const string &key, const string &secret);
    void makeBotCoHost(unsigned int botId);

    function<void()> onAuth = [&]()
    {
        if (!m_meetingService) return;
        auto e = isMeetingStart() ? start() : join();
        string action = isMeetingStart() ? "start" : "join";

        if (hasError(e, action + " a meeting"))
            exit(e);
    };

    function<void()> onJoin = [&]()
    {
        // 1. Validate meeting service
        if (!m_meetingService) {
            Log::error("Meeting service not initialized in onJoin");
            return;
        }

        // 2. Set up reminder controller
        auto *reminderController = m_meetingService->GetMeetingReminderController();
        if (reminderController)
            reminderController->SetEvent(new MeetingReminderEvent());

        // 3. Get participant controller
        m_participantsCtl = m_meetingService->GetMeetingParticipantsController();
        if (!m_participantsCtl) {
            Log::error("Failed to get participants controller.");
            return;
        }

        // 4. Get participants list
        IList<unsigned int> *participantsList = m_participantsCtl->GetParticipantsList();
        if (!participantsList) {
            Log::error("Failed to retrieve participants list.");
            return;
        }

        Log::info("Total participants: " + std::to_string(participantsList->GetCount()));
        
        // 5. Find bot and host
        unsigned int botId = 0;
        unsigned int hostId = 0;
        string botName = m_config.displayName();

        for (int i = 0; i < participantsList->GetCount(); ++i) {
            unsigned int participantId = participantsList->GetItem(i);
            IUserInfo *userInfo = m_participantsCtl->GetUserByUserID(participantId);
            
            if (!userInfo) {
                Log::error("Failed to get user info for participant " + std::to_string(participantId));
                std::cerr<< "Failed to get user info for participant " + std::to_string(participantId)<< std::endl;
                continue;
            }

            string username = userInfo->GetUserName();

            // Identify bot
            if (username == botName) {
                Log::info("Bot found with ID: " + std::to_string(participantId));
                std::cout<<"bot_id:  " << std::to_string(participantId) << std::endl;
                botId = participantId;
            } else {
                Log::info("Participant ID: " + std::to_string(participantId));
                std::cout<<"Participant ID: " << std::to_string(participantId)<< std::endl;
                std::cout<<"Participant name: "<< username << std::endl;
                Log::info("Participant: " + username );
            }

            // Identify host
            if (userInfo->IsHost()) {
                Log::info("Host found User: " + username);
                std::cout<<"Host found: " << username << std::endl;
                hostId = participantId;
            }
        }

        // 5.1 Make bot co-host
        if (botId) {
            Log::info("Attempting to make bot co-host");
            std::cout<<"Attempting to make bot co-host"<<std::endl;
            makeBotCoHost(botId);
        }

        // 6. Handle recording setup
        auto recordingCtrl = m_meetingService->GetMeetingRecordingController();
        if (recordingCtrl) {
            // Set this class as the event handler
            recordingCtrl->SetEvent(this);

            auto allow_err = recordingCtrl->AllowLocalRecording(botId);

            // trying this way instead
            if(allow_err == SDKERR_SUCCESS) {
                Log::info("Local recording permission granted");
                std::cout<<"Local recording permission granted"<<std::endl;
            }else{
                std::cout<<"Local recording permission not granted: "<< allow_err <<std::endl;
            }
            
            // Try different approaches to start recording
            if (m_config.useRawRecording()) {
                if (recordingCtrl->CanStartRawRecording() == SDKERR_SUCCESS) {
                    // We already have permission, start recording
                    Log::info("We have recording permission, starting recording...");
                    std::cout<<"e have recording permission, starting recording..."<<std::endl;
                    startRawRecording();
                } else if (m_config.zak().empty()) {
                    // No ZAK token, try to request permission or become co-host
                    Log::info("No recording permission, trying to obtain it...");
                    std::cerr<<"No recording permission, trying to obtain it..."<<std::endl;
                    
                    // If we found the host and our bot, try to become co-host
                    if (hostId && botId) {
                        Log::info("Attempting to make bot co-host to gain recording permission");
                        std::cout<<"Attempting to make bot co-host to gain recording permission"<<std::endl;
                        SDKError err = m_participantsCtl->AssignCoHost(botId);
                        if (hasError(err, "make bot co-host")) {
                            // Failed to make co-host, request recording permission
                            Log::info("Failed to make bot co-host, requesting recording permission");
                            std::cerr<< "Failed to make bot co-host, requesting recording permission" << std::endl;
                            recordingCtrl->RequestLocalRecordingPrivilege();
                        } else {
                            // Successfully made co-host, try recording again
                            Log::success("Bot is now co-host, trying to start recording");
                            std::cout<<"Bot is now co-host, trying to start recording"<<std::endl;
                            startRawRecording();
                        }
                    } else {
                        // No host found or bot not found, just request permission
                        Log::info("Requesting recording permission from host");
                        recordingCtrl->RequestLocalRecordingPrivilege();
                    }
                } else {
                    // We have a ZAK token, try starting recording directly
                    Log::info("Using ZAK token to start recording");
                    std::cout<< "Using ZAK token to start recording"<< std::endl;
                    startRawRecording();
                }
            }
        }
    };

public:
    Zoom() = default;
    virtual ~Zoom() {};

    SDKError init();
    SDKError auth();
    SDKError config(int ac, char **av);
    SDKError join();
    SDKError start();
    SDKError leave();
    SDKError clean();
    SDKError startRawRecording();
    SDKError stopRawRecording();
    bool isMeetingStart();
    static bool hasError(SDKError e, const string &action = "");
};

#endif // MEETING_SDK_LINUX_SAMPLE_ZOOM_H
