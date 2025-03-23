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
        if(recordingCtrl){
            recordingCtrl->SetEvent(this); // this class is event handler
            std::string localRecordingToken = m_config.oAuthtoken();

            recordingCtrl->AllowLocalRecording(botId); // only works if bot is cohost
            
            SDKError canRecord = recordingCtrl->CanStartRawRecording();
            if (canRecord == SDKERR_SUCCESS) {
                std::cout << "Bot alreadypermission." << std::endl;
                startRawRecording();
            }else{
                std::cout << "Bot does not have permission." << std::endl;
                std::cout << "requesting Permissions from host.."<< std::endl;
                SDKError requestErr = recordingCtrl->RequestLocalRecordingPrivilege();
                if (requestErr == SDKERR_SUCCESS) {
                    std::cout << "Successfully requested local recording privilege" << std::endl;
                    startRawRecording();
                }else{
                    std::cerr << "Failed to request local recording privilege" << std::endl;
                }

            }

            // can the user start recording

            // SDKError tokenErr = recordingCtrl->SetLocalRecordingToken(localRecordingToken.c_str());
            // if (hasError(tokenErr, "set local recording token")) {
            //     std::cerr << "Failed to set local recording token" << std::endl;
            // }else{
            //     std::cout << "Successfully set local recording token" << std::endl;

            //     SDKError recordErr = startRawRecording();
            //     if (hasError(recordErr, "start raw recording")) {
            //         std::cerr << "Failed to start raw recording" << std::endl;
            //     }else{
            //         std::cout << "Successfully started raw recording" << std::endl;
            //     }
            // }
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
